export const SQUARESPACE_SHOP_URL = 'https://www.thecannoliwalla.com.au/shop?format=json';

export const FLAVOUR_DEFS = [
  {
    key: 'mango_rajbhog',
    label: 'Mango Rajbhog - Royal Nutty',
    aliases: ['mango rajbhog', 'royal nutty mango', 'rajbhog mango'],
  },
  {
    key: 'rose_rajbhog',
    label: 'Rose Rajbhog - Royal Nutty',
    aliases: ['rose rajbhog', 'royal nutty rose', 'rajbhog rose'],
  },
  {
    key: 'og_rajbhog',
    label: 'The OG Rajbhog - Royal nutty',
    aliases: ['the og rajbhog', 'og rajbhog', 'traditional rajbhog', 'rajbhog', 'royal nutty'],
  },
  {
    key: 'cookies_and_cream',
    label: 'Cookies & Cream',
    aliases: ['cookies and cream', 'cookies & cream', 'cookies n cream', 'cookie and cream', 'oreo', 'c&c'],
  },
  {
    key: 'coconut',
    label: 'Coconut (Vegan)',
    aliases: ['coconut (vegan)', 'coconut vegan', 'coconut', 'vegan'],
  },
  {
    key: 'pistachio',
    label: 'Pistachio',
    aliases: ['pistachio', 'pistachios', 'pista'],
  },
  {
    key: 'cappuccino',
    label: 'Cappuccino',
    aliases: ['cappuccino', 'cappucino', 'coffee', 'espresso'],
  },
  {
    key: 'biscoff',
    label: 'Biscoff',
    aliases: ['biscoff', 'lotus biscoff', 'lotus'],
  },
  {
    key: 'vanilla',
    label: 'Vanilla',
    aliases: ['vanilla'],
  },
  {
    key: 'mango',
    label: 'Mango',
    aliases: ['mango', 'mangoes', 'alphonso'],
  },
  {
    key: 'rose',
    label: 'Rose',
    aliases: ['rose', 'gulab'],
  },
  {
    key: 'assorted',
    label: 'Assorted',
    aliases: ['assorted', 'mixed', 'mix', 'variety'],
  },
  {
    key: 'og',
    label: 'The OG (Traditional)',
    aliases: ['the og (traditional)', 'the og', 'og', 'traditional', 'classic', 'original', 'elaichi', 'kesar'],
  },
  {
    key: 'honey',
    label: 'Honey',
    aliases: ['honey'],
  },
  {
    key: 'chilli',
    label: 'Chilli',
    aliases: ['chilli', 'chili', 'spicy'],
  },
];

export function normalizeFlavourKey(raw) {
  if (!raw) return null;
  const trimmedRaw = String(raw).trim();
  const exactKey = FLAVOUR_DEFS.find((d) => d.key === trimmedRaw);
  if (exactKey) return exactKey.key;

  const cleaned = trimmedRaw
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/[-_–—()/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const def of FLAVOUR_DEFS) {
    for (const alias of def.aliases) {
      const normAlias = alias.replace(/[-_–—()/]/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleaned === normAlias || cleaned.startsWith(normAlias + ' ') || cleaned.includes(normAlias)) {
        return def.key;
      }
    }
  }
  return cleaned.replace(/[^a-z0-9]+/g, '_');
}

export function getFlavourLabel(flavourKey) {
  const found = FLAVOUR_DEFS.find((f) => f.key === flavourKey);
  return found ? found.label : flavourKey || 'Standard';
}

function detectProductKey(item) {
  const urlId = (item.urlId || '').toLowerCase();
  const title = (item.title || '').toLowerCase();
  if (urlId.includes('cannoli') || title.includes('cannoli')) return 'cannoli';
  if (urlId === 'product-1-229dl' || title.includes('shrikhand tub')) return 'shrikhand_tub';
  if (urlId.includes('shrikhand-cups') || title.includes('shrimisu')) return 'shrimisu';
  if (urlId.includes('nut-bars') || title.includes('nut bar')) return 'nut_bars';
  if (urlId.includes('platter') || title.includes('platter')) return 'platter';
  return urlId.replace(/[^a-z0-9]+/g, '_') || 'other';
}

function parseVariantMeta(productKey, attributes = {}) {
  const rawFlavour = attributes['Flavour'] || attributes['Flavor'] || null;
  const flavourKey = rawFlavour ? normalizeFlavourKey(rawFlavour) : null;
  const rawSize =
    attributes['Size'] ||
    attributes['ShriMisu™ Size'] ||
    attributes['Shrimisu Size'] ||
    Object.entries(attributes).find(([k]) => k.toLowerCase().includes('size'))?.[1] ||
    null;

  let packSize = 1;
  let weightGrams = null;
  let formatKey = 'unit';

  if (productKey === 'cannoli') {
    formatKey = 'box';
    const m = String(rawSize || '').match(/(\d+)/);
    packSize = m ? Number(m[1]) : 6;
  } else if (productKey === 'shrikhand_tub') {
    formatKey = 'tub';
    const s = String(rawSize || '').toLowerCase();
    if (s.includes('kg')) {
      const m = s.match(/(\d+(?:\.\d+)?)/);
      weightGrams = m ? Math.round(Number(m[1]) * 1000) : 1000;
    } else {
      const m = s.match(/(\d+)/);
      weightGrams = m ? Number(m[1]) : 250;
    }
  } else if (productKey === 'shrimisu') {
    const s = String(rawSize || '').toLowerCase();
    if (s.includes('cup')) {
      formatKey = 'cups';
      const m = s.match(/(\d+)/);
      packSize = m ? Number(m[1]) : 4;
    } else if (s.includes('small jar')) {
      formatKey = 'small_jar';
      weightGrams = 110;
    } else if (s.includes('medium jar')) {
      formatKey = 'medium_jar';
      weightGrams = 220;
    } else if (s.includes('small tub')) {
      formatKey = 'small_tub';
      weightGrams = 250;
    } else if (s.includes('large tub')) {
      formatKey = 'large_tub';
      weightGrams = 500;
    }
  } else if (productKey === 'nut_bars') {
    formatKey = 'pack';
    const m = String(rawSize || '').match(/(\d+)/);
    packSize = m ? Number(m[1]) : 10;
  } else if (productKey === 'platter') {
    formatKey = 'platter';
    packSize = 1;
  }

  return {
    flavourKey,
    flavourLabel: rawFlavour || null,
    sizeLabel: rawSize || null,
    formatKey,
    packSize,
    weightGrams,
  };
}

function parsePriceCents(variant) {
  if (variant.onSale && typeof variant.salePrice === 'number' && variant.salePrice > 0) {
    return Math.round(variant.salePrice);
  }
  if (typeof variant.price === 'number' && variant.price > 0) {
    return Math.round(variant.price);
  }
  if (variant.priceMoney?.value) {
    return Math.round(Number(variant.priceMoney.value) * 100);
  }
  return 0;
}

export function normalizeCatalog(rawJson, meta = {}) {
  const currency =
    rawJson?.currency ||
    rawJson?.websiteSettings?.storeSettings?.selectedCurrency ||
    'AUD';

  const products = {};
  const productList = [];

  for (const item of rawJson.items || []) {
    const productKey = detectProductKey(item);
    const variants = (item.structuredContent?.variants || []).map((v) => {
      const vMeta = parseVariantMeta(productKey, v.attributes || {});
      return {
        sku: v.sku || null,
        priceCents: parsePriceCents(v),
        attributes: v.attributes || {},
        ...vMeta,
      };
    });

    const flavours = [];
    const seenFlavours = new Set();
    for (const v of variants) {
      if (v.flavourKey && !seenFlavours.has(v.flavourKey)) {
        seenFlavours.add(v.flavourKey);
        flavours.push({ key: v.flavourKey, label: v.flavourLabel });
      }
    }

    const productObj = {
      productKey,
      id: item.id,
      title: item.title,
      urlId: item.urlId,
      fullUrl: `https://www.thecannoliwalla.com.au${item.fullUrl || '/shop'}`,
      flavours,
      variants,
    };

    products[productKey] = productObj;
    productList.push(productObj);
  }

  return {
    currency,
    source: meta.source || 'snapshot',
    fetchedAt: meta.fetchedAt || rawJson.fetchedAt || new Date().toISOString(),
    shopUrl: SQUARESPACE_SHOP_URL,
    products,
    productList,
  };
}
