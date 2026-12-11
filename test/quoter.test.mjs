import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeCatalog } from '../lib/catalog.mjs';
import { parseOrderTextRuleBased } from '../lib/parser.mjs';
import { calculateOrderQuote } from '../lib/pricing.mjs';
import { createAppServer } from '../server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapRaw = JSON.parse(
  await fs.readFile(path.join(__dirname, '..', 'data', 'catalog-snapshot.json'), 'utf8')
);
const catalog = normalizeCatalog(snapRaw, { source: 'snapshot' });

test('Exact user example: 250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis', () => {
  const items = parseOrderTextRuleBased(
    '250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis'
  );
  assert.equal(items.length, 3);

  const quote = calculateOrderQuote(items, catalog);
  // 250g Rose ($10.86) + 250g Pistachio ($11.43) + Mango Box of 6 ($20.50) + 4x Mango Single ($3.42 * 4 = $13.68) = $56.47
  assert.equal(quote.lineItems.length, 4);
  assert.equal(quote.lineItems[0].lineTotalCents, 1086);
  assert.equal(quote.lineItems[1].lineTotalCents, 1143);
  assert.equal(quote.lineItems[2].lineTotalCents, 2050);
  assert.equal(quote.lineItems[3].lineTotalCents, 1368);
  assert.equal(quote.lineItems[3].isProrated, true);
  assert.equal(quote.totalCents, 5647);
  assert.equal(quote.formattedTotal, '$56.47');
  assert.equal(quote.meetsCannoliMinimum, true);
  assert.equal(quote.warnings.length, 0);
});

test('Enforces 6-cannoli minimum order across order, while allowing 3+3 across flavours', () => {
  const underMin = calculateOrderQuote(parseOrderTextRuleBased('4 rose cannolis'), catalog);
  assert.equal(underMin.totalCannoliPieces, 4);
  assert.equal(underMin.meetsCannoliMinimum, false);
  assert.ok(underMin.warnings.some((w) => w.includes('Minimum cannoli order is 6')));

  const mixedSix = calculateOrderQuote(
    parseOrderTextRuleBased('3 rose and 3 pistachio cannolis'),
    catalog
  );
  assert.equal(mixedSix.totalCannoliPieces, 6);
  assert.equal(mixedSix.meetsCannoliMinimum, true);
  assert.equal(mixedSix.warnings.length, 0);
});

test('Exact pack decomposition for Box of 15 cannolis, 8 ShriMisu cups (2x4), and Platter', () => {
  const items = parseOrderTextRuleBased(
    '15 pistachio cannolis, 8 mango shrimisu cups, and 1 shrikhand platter'
  );
  const quote = calculateOrderQuote(items, catalog);
  // 15 Pistachio Cannolis = Box of 15 ($45.26)
  // 8 Mango ShriMisu Cups = 2x Pack of 4 ($30.00)
  // 1 Shrikhand Platter = $30.97
  // Total = $106.23
  assert.equal(quote.totalCents, 4526 + 3000 + 3097);
  assert.equal(quote.formattedTotal, '$106.23');
});

test('Protects "Cookies and Cream" from splitting on "and", plus Rajbhog & Nut Bars', () => {
  const items = parseOrderTextRuleBased(
    '500g cookies and cream shrikhand, 250g mango rajbhog shrikhand, and 2 packs chilli nut bars'
  );
  assert.equal(items.length, 3);
  const quote = calculateOrderQuote(items, catalog);
  // 500gm Cookies & Cream ($18.39) + 250gm Mango Rajbhog ($12.43) + 2x Chilli Nut Bars ($26.39 * 2 = $52.78) = $83.60
  assert.equal(quote.totalCents, 1839 + 1243 + 5278);
  assert.equal(quote.formattedTotal, '$83.60');
});

test('HTTP API /api/quote and /api/whatsapp (Twilio & Meta) respond accurately', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /api/quote
    const qRes = await fetch(`${base}/api/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: '250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis',
      }),
    });
    const qJson = await qRes.json();
    assert.equal(qJson.ok, true);
    assert.equal(qJson.quote.formattedTotal, '$56.47');

    // 2. Twilio WhatsApp webhook
    const twRes = await fetch(`${base}/api/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        From: 'whatsapp:+61400000000',
        Body: '250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis',
      }),
    });
    const twXml = await twRes.text();
    assert.equal(twRes.status, 200);
    assert.ok(twXml.includes('$56.47 AUD'));

    // 3. Meta WhatsApp Cloud API verification + message
    const verifyRes = await fetch(
      `${base}/api/whatsapp?hub.mode=subscribe&hub.verify_token=cannoliwalla_verify&hub.challenge=98765`
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(await verifyRes.text(), '98765');
  } finally {
    server.close();
  }
});
