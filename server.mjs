import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getCatalog } from './lib/catalog.mjs';
import { parseOrderText } from './lib/parser.mjs';
import { calculateOrderQuote } from './lib/pricing.mjs';
import {
  handleMetaWebhookVerify,
  handleMetaWebhookMessage,
  handleTwilioWebhookMessage,
} from './lib/whatsapp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3456);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      // Health check
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'cannoliwalla-quoter' });
      }

      // Catalog fetch & refresh
      if (req.method === 'GET' && url.pathname === '/api/catalog') {
        const catalog = await getCatalog({ forceRefresh: false });
        return sendJson(res, 200, catalog);
      }
      if (req.method === 'POST' && url.pathname === '/api/catalog/refresh') {
        const catalog = await getCatalog({ forceRefresh: true });
        return sendJson(res, 200, catalog);
      }

      // Quote endpoint (accepts { text } to parse + quote, OR { items } for direct UI edits)
      if (req.method === 'POST' && url.pathname === '/api/quote') {
        const raw = await readBody(req);
        const body = raw ? JSON.parse(raw) : {};
        const catalog = await getCatalog({ forceRefresh: Boolean(body.forceRefresh) });

        let items = [];
        let parserUsed = 'direct-items';

        if (Array.isArray(body.items)) {
          items = body.items;
        } else if (typeof body.text === 'string') {
          const parsed = await parseOrderText(body.text, {
            geminiApiKey: body.geminiApiKey || process.env.GEMINI_API_KEY,
          });
          items = parsed.items;
          parserUsed = parsed.parserUsed;
        }

        const quote = calculateOrderQuote(items, catalog);
        return sendJson(res, 200, {
          ok: true,
          parserUsed,
          parsedItems: items,
          quote,
        });
      }

      // WhatsApp Bot Webhook (Meta Cloud API GET/POST + Twilio WhatsApp POST)
      if (url.pathname === '/api/whatsapp') {
        if (req.method === 'GET') {
          const out = handleMetaWebhookVerify(url.searchParams);
          res.writeHead(out.status, { 'Content-Type': out.contentType });
          return res.end(out.body);
        }
        if (req.method === 'POST') {
          const raw = await readBody(req);
          const contentType = (req.headers['content-type'] || '').toLowerCase();

          if (contentType.includes('application/x-www-form-urlencoded')) {
            const formParams = new URLSearchParams(raw);
            const out = await handleTwilioWebhookMessage(formParams);
            res.writeHead(out.status, { 'Content-Type': out.contentType });
            return res.end(out.body);
          }

          const payload = raw ? JSON.parse(raw) : {};
          const out = await handleMetaWebhookMessage(payload);
          res.writeHead(out.status, { 'Content-Type': out.contentType });
          return res.end(out.body);
        }
      }

      // Static files from public/
      if (req.method === 'GET' || req.method === 'HEAD') {
        const relPath = url.pathname === '/' ? '/index.html' : url.pathname;
        const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
        const filePath = path.join(PUBLIC_DIR, safePath);
        if (!filePath.startsWith(PUBLIC_DIR)) {
          res.writeHead(403);
          return res.end('Forbidden');
        }
        try {
          const data = await fs.readFile(filePath);
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          });
          return res.end(req.method === 'HEAD' ? undefined : data);
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end(req.method === 'HEAD' ? undefined : 'Not found');
        }
      }

      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || 'Internal Server Error' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createAppServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cannoliwalla Order Quoter listening on http://localhost:${PORT}`);
  });
}
