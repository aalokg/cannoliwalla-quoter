import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SQUARESPACE_SHOP_URL,
  FLAVOUR_DEFS,
  normalizeFlavourKey,
  getFlavourLabel,
  normalizeCatalog,
} from './catalog-core.mjs';

export { FLAVOUR_DEFS, normalizeFlavourKey, getFlavourLabel, normalizeCatalog };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = path.join(__dirname, '..', 'data', 'catalog-snapshot.json');
const CACHE_TTL_MS = 15 * 60 * 1000;

let cachedCatalog = null;
let cachedAt = 0;

export async function getCatalog({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedCatalog && now - cachedAt < CACHE_TTL_MS) {
    return cachedCatalog;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(SQUARESPACE_SHOP_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CannoliwallaQuoter/1.0)' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const liveJson = await res.json();
      if (Array.isArray(liveJson?.items) && liveJson.items.length > 0) {
        const fetchedAt = new Date().toISOString();
        cachedCatalog = normalizeCatalog(liveJson, { source: 'live', fetchedAt });
        cachedAt = now;
        saveSlimSnapshot(liveJson, fetchedAt).catch(() => {});
        return cachedCatalog;
      }
    }
  } catch {
    // Fall back to local snapshot if offline
  }

  const rawText = await fs.readFile(SNAPSHOT_PATH, 'utf8');
  const snapJson = JSON.parse(rawText);
  cachedCatalog = normalizeCatalog(snapJson, {
    source: 'snapshot',
    fetchedAt: snapJson.fetchedAt,
  });
  cachedAt = now;
  return cachedCatalog;
}

async function saveSlimSnapshot(raw, fetchedAt) {
  const slim = {
    fetchedAt,
    sourceUrl: SQUARESPACE_SHOP_URL,
    currency: raw?.websiteSettings?.storeSettings?.selectedCurrency || 'AUD',
    items: (raw.items || []).map((it) => ({
      id: it.id,
      title: it.title,
      urlId: it.urlId,
      fullUrl: it.fullUrl,
      excerpt: it.excerpt,
      structuredContent: {
        variantOptionOrdering: it.structuredContent?.variantOptionOrdering || [],
        variants: (it.structuredContent?.variants || []).map((v) => ({
          sku: v.sku,
          price: v.price,
          priceMoney: v.priceMoney,
          onSale: v.onSale,
          salePrice: v.salePrice,
          attributes: v.attributes || {},
        })),
      },
    })),
  };
  await fs.writeFile(SNAPSHOT_PATH, JSON.stringify(slim, null, 2));
}
