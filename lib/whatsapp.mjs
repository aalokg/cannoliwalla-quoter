import { getCatalog } from './catalog.mjs';
import { parseOrderText } from './parser.mjs';
import { calculateOrderQuote } from './pricing.mjs';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isSenderAllowed(senderRaw) {
  const allowEnv = process.env.WHATSAPP_ALLOWED_NUMBERS;
  if (!allowEnv || !allowEnv.trim()) return true;
  const allowed = allowEnv
    .split(',')
    .map((s) => s.replace(/[^0-9]/g, ''))
    .filter(Boolean);
  if (allowed.length === 0) return true;
  const normalizedSender = String(senderRaw || '').replace(/[^0-9]/g, '');
  return allowed.includes(normalizedSender);
}

export async function buildQuoteReplyForText(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || /^(hi|hello|help|menu|\?)$/i.test(trimmed)) {
    return [
      '*The Cannoliwalla — Order Quoter Bot*',
      '',
      'Send or forward any order text and I will reply with the exact AUD breakdown from the live website catalog.',
      '',
      '_Example:_',
      '`250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis`',
    ].join('\n');
  }

  const forceRefresh = /^!refresh\b/i.test(trimmed);
  const cleanText = trimmed.replace(/^!refresh\s*/i, '');
  const catalog = await getCatalog({ forceRefresh });
  if (!cleanText) {
    return `✅ Catalog refreshed (${catalog.productList.length} products synced from Squarespace).`;
  }

  const { items } = await parseOrderText(cleanText);
  const quote = calculateOrderQuote(items, catalog);
  return quote.whatsappMessage;
}

/**
 * Meta WhatsApp Cloud API GET webhook verification
 */
export function handleMetaWebhookVerify(queryParams) {
  const mode = queryParams.get('hub.mode');
  const token = queryParams.get('hub.verify_token');
  const challenge = queryParams.get('hub.challenge');
  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN || 'cannoliwalla_verify';

  if (mode === 'subscribe' && token === expectedToken) {
    return { status: 200, body: challenge || '', contentType: 'text/plain' };
  }
  return { status: 403, body: 'Forbidden: verify_token mismatch', contentType: 'text/plain' };
}

/**
 * Meta WhatsApp Cloud API POST incoming message handler
 */
export async function handleMetaWebhookMessage(payload) {
  const entries = payload?.entry || [];
  const replies = [];

  for (const entry of entries) {
    for (const change of entry?.changes || []) {
      const value = change?.value || {};
      const phoneNumberId = value?.metadata?.phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;
      for (const msg of value?.messages || []) {
        if (msg.type !== 'text' || !msg.text?.body) continue;
        if (!isSenderAllowed(msg.from)) continue;

        const replyText = await buildQuoteReplyForText(msg.text.body);
        replies.push({ to: msg.from, replyText });

        const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
        if (accessToken && phoneNumberId) {
          await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: msg.from,
              type: 'text',
              text: { body: replyText },
            }),
          });
        }
      }
    }
  }

  return { status: 200, body: JSON.stringify({ ok: true, replies }), contentType: 'application/json' };
}

/**
 * Twilio WhatsApp Sandbox / Messaging POST handler (application/x-www-form-urlencoded)
 */
export async function handleTwilioWebhookMessage(formParams) {
  const from = formParams.get('From') || '';
  const body = formParams.get('Body') || '';

  if (!isSenderAllowed(from)) {
    return {
      status: 200,
      contentType: 'text/xml',
      body: '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
    };
  }

  const replyText = await buildQuoteReplyForText(body);
  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(replyText)}</Message></Response>`;
  return { status: 200, contentType: 'text/xml', body: twiml };
}
