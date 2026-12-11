import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCatalog } from '../lib/catalog.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PUBLIC_LIB_DIR = path.join(PUBLIC_DIR, 'lib');

await fs.mkdir(PUBLIC_LIB_DIR, { recursive: true });

// 1. Sync fresh catalog from Squarespace (or snapshot fallback) and write public/catalog.json
const catalog = await getCatalog({ forceRefresh: true });
await fs.writeFile(path.join(PUBLIC_DIR, 'catalog.json'), JSON.stringify(catalog, null, 2));

// 2. Copy browser-compatible ES modules into public/lib/
await fs.copyFile(path.join(ROOT, 'lib', 'catalog-core.mjs'), path.join(PUBLIC_LIB_DIR, 'catalog.mjs'));

// Ensure parser.mjs is browser-safe (guard process.env reference)
const parserSrc = await fs.readFile(path.join(ROOT, 'lib', 'parser.mjs'), 'utf8');
const browserSafeParser = parserSrc.replace(
  'geminiApiKey = process.env.GEMINI_API_KEY',
  "geminiApiKey = (typeof process !== 'undefined' && process.env ? process.env.GEMINI_API_KEY : '')"
);
await fs.writeFile(path.join(PUBLIC_LIB_DIR, 'parser.mjs'), browserSafeParser);
await fs.copyFile(path.join(ROOT, 'lib', 'pricing.mjs'), path.join(PUBLIC_LIB_DIR, 'pricing.mjs'));
await fs.writeFile(path.join(PUBLIC_DIR, '.nojekyll'), '');

console.log(
  `Built static GitHub Pages bundle in public/ (${catalog.productList.length} products, source=${catalog.source}, fetchedAt=${catalog.fetchedAt})`
);
