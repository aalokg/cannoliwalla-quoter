import { FLAVOUR_DEFS } from './catalog.mjs';

const WORD_NUMBERS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  couple: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  sixteen: 16,
  twenty: 20,
  thirty: 30,
  'thirty five': 35,
};

function protectPhrases(text) {
  return text
    .replace(/cookies\s*(?:and|&|n)\s*cream/gi, '__COOKIES_AND_CREAM__')
    .replace(/sweet\s*(?:and|&)\s*tangy/gi, ' ');
}

function restorePhrases(text) {
  return text.replace(/__COOKIES_AND_CREAM__/g, 'cookies and cream');
}

function detectProductInText(segment) {
  const s = segment.toLowerCase();
  if (/\bshri\s*misu\b|\btiramisu\b/.test(s)) return 'shrimisu';
  if (/\bplatter\b/.test(s)) return 'platter';
  if (/\bnut\s*bars?\b/.test(s)) return 'nut_bars';
  if (/\bcannol(?:i|is|o)\b/.test(s)) return 'cannoli';
  if (/\bshrikhand\b/.test(s)) return 'shrikhand_tub';
  // Disambiguate "tub" or "jar" or "cups" when shrimisu wasn't stated
  if (/\b(?:small|medium|med)\s+jars?\b/.test(s)) return 'shrimisu';
  if (/\bcups?\b/.test(s)) return 'shrimisu';
  if (/\btubs?\b/.test(s)) return 'shrikhand_tub';
  return null;
}

function detectShriMisuFormat(segment) {
  const s = segment.toLowerCase();
  if (/\bsmall\s+jars?\b|\b110\s*g(?:m|ms|rams?)?\b/.test(s)) return 'small_jar';
  if (/\b(?:medium|med)\s+jars?\b|\b220\s*g(?:m|ms|rams?)?\b/.test(s)) return 'medium_jar';
  if (/\bsmall\s+tubs?\b/.test(s)) return 'small_tub';
  if (/\b(?:large|big)\s+tubs?\b/.test(s)) return 'large_tub';
  if (/\b250\s*g(?:m|ms|rams?)?\b/.test(s) && /\btubs?\b/.test(s)) return 'small_tub';
  if (/\b500\s*g(?:m|ms|rams?)?\b/.test(s) && /\btubs?\b/.test(s)) return 'large_tub';
  if (/\bcups?\b|\bpacks?\b/.test(s)) return 'cups';
  return null;
}

function detectFlavourInText(segment) {
  const s = restorePhrases(segment)
    .toLowerCase()
    .replace(/[-–—()/]/g, ' ')
    .replace(/\s+/g, ' ');

  for (const def of FLAVOUR_DEFS) {
    for (const alias of def.aliases) {
      const escaped = alias
        .replace(/[-–—()/]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|\\b)${escaped}(?:s)?(?:\\b|$)`, 'i');
      if (re.test(s)) {
        return def.key;
      }
    }
  }
  return null;
}

function extractWeightAndClean(segment) {
  let remaining = segment;
  let weightGrams = null;

  // Match e.g. "250g", "250 gm", "500gms", "1kg", "1.5 kg", "250 grams"
  const weightRe = /\b(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|gm|gms|g|grams?)\b/i;
  const m = remaining.match(weightRe);
  if (m) {
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    weightGrams = unit.startsWith('k') ? Math.round(val * 1000) : Math.round(val);
    remaining = remaining.replace(m[0], ' ');
  }
  return { weightGrams, remaining };
}

function extractBoxOrPackAndClean(segment) {
  let remaining = segment;

  // E.g. "2 boxes of 15", "2 x box of 6", "a box of 35", "3 packs of 4", "pack of 10"
  const multiBoxRe =
    /\b(?:(\d+|a|an|one|two|three|four|five|six)\s*(?:x|×)?\s*)?(box(?:es)?|packs?)\s+of\s+(\d+)\b/i;
  const m = remaining.match(multiBoxRe);
  if (m) {
    const rawCount = (m[1] || '1').toLowerCase();
    const count = /^\d+$/.test(rawCount) ? Number(rawCount) : WORD_NUMBERS[rawCount] || 1;
    const kind = m[2].toLowerCase().startsWith('box') ? 'box' : 'pack';
    const packSize = Number(m[3]);
    remaining = remaining.replace(m[0], ' ');
    return { unitMode: kind, packSize, quantity: count, remaining };
  }

  // E.g. "2 packs honey nut bars" or "1 pack" (packSize inferred later from product)
  const simplePackRe = /\b(\d+|a|an|one|two|three|four|five|six)\s*(?:x|×)?\s*(packs?)\b/i;
  const m2 = remaining.match(simplePackRe);
  if (m2) {
    const rawCount = m2[1].toLowerCase();
    const count = /^\d+$/.test(rawCount) ? Number(rawCount) : WORD_NUMBERS[rawCount] || 1;
    remaining = remaining.replace(m2[0], ' ');
    return { unitMode: 'pack', packSize: null, quantity: count, remaining };
  }

  return { unitMode: null, packSize: null, quantity: null, remaining };
}

function extractQuantity(cleanedSegment) {
  const s = cleanedSegment.toLowerCase().trim();

  // Dozen patterns
  if (/\bhalf\s+(?:a\s+)?dozen\b/.test(s)) return 6;
  const dozMatch = s.match(/\b(\d+|a|an|one|two|three|four)\s+dozen\b/);
  if (dozMatch) {
    const mult = /^\d+$/.test(dozMatch[1]) ? Number(dozMatch[1]) : WORD_NUMBERS[dozMatch[1]] || 1;
    return mult * 12;
  }
  if (/\bdozen\b/.test(s)) return 12;

  // Explicit multiplier like "x 2", "x2", "2x"
  const multAfter = s.match(/(?:^|\s)[x×]\s*(\d+)\b/);
  if (multAfter) return Number(multAfter[1]);
  const multBefore = s.match(/\b(\d+)\s*[x×](?:\s|$)/);
  if (multBefore) return Number(multBefore[1]);

  // Any standalone integer left after stripping weights & pack sizes
  const numMatch = s.match(/\b(\d+)\b/);
  if (numMatch) return Number(numMatch[1]);

  // Word numbers
  for (const [word, val] of Object.entries(WORD_NUMBERS)) {
    if (word === 'a' || word === 'an') continue;
    const re = new RegExp(`\\b${word}\\b`, 'i');
    if (re.test(s)) return val;
  }

  return null;
}

/**
 * Rule-based deterministic natural-language parser tailored to The Cannoliwalla's catalog.
 * Handles coordinated phrases like:
 *   "250g rose and 250g pistachio shrikhand tubs and 10 mango cannolis"
 *   "Cannolis: 10 mango, 6 rose, 15 og"
 *   "2x 500g mango & rose shrikhand tubs"
 */
export function parseOrderTextRuleBased(rawText) {
  if (!rawText || !String(rawText).trim()) return [];

  const protectedText = protectPhrases(String(rawText));

  // Split into lines first, then clauses within each line
  const rawLines = protectedText
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  const tokens = [];

  for (const line of rawLines) {
    // Check for category header prefix like "Cannolis: 10 mango, 6 rose"
    let headerProduct = null;
    let headerWeight = null;
    let body = line;

    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && colonIdx < 40) {
      const prefix = line.slice(0, colonIdx);
      const rest = line.slice(colonIdx + 1);
      const detectedHeaderProd = detectProductInText(prefix);
      if (detectedHeaderProd && !detectFlavourInText(prefix)) {
        headerProduct = detectedHeaderProd;
        headerWeight = extractWeightAndClean(prefix).weightGrams;
        body = rest;
      }
    }

    const parts = body
      .split(/,|\+|\s+&\s+|\s+\band\b\s+|\s+\bplus\b\s+|\s+\balso\b\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);

    const lineStartIdx = tokens.length;

    for (const part of parts) {
      const restored = restorePhrases(part);
      const explicitProduct = detectProductInText(restored);
      const shrimisuFormat = detectShriMisuFormat(restored);
      const flavourKey = detectFlavourInText(part);

      const { weightGrams, remaining: afterWeight } = extractWeightAndClean(restored);
      const {
        unitMode: packUnitMode,
        packSize,
        quantity: packQty,
        remaining: afterPack,
      } = extractBoxOrPackAndClean(afterWeight);

      const extractedQty = packQty ?? extractQuantity(afterPack);

      // Skip pure conversational filler segments (no product, no flavour, no weight)
      if (!explicitProduct && !flavourKey && !weightGrams && !headerProduct) {
        continue;
      }
      // If only a product word appeared with no flavour/qty/weight in a greeting, keep only if platter
      if (
        explicitProduct !== 'platter' &&
        !flavourKey &&
        extractedQty === null &&
        !weightGrams &&
        /\b(?:order|quote|price|cost|how much|looking for|need)\b/i.test(restored)
      ) {
        continue;
      }

      tokens.push({
        rawSegment: restored,
        explicitProduct,
        productKey: explicitProduct || headerProduct || null,
        flavourKey,
        weightGrams: weightGrams || headerWeight || null,
        shrimisuFormat,
        unitMode: packUnitMode,
        packSize,
        explicitQty: extractedQty,
      });
    }

    const lineEndIdx = tokens.length - 1;

    // 1. Right-to-Left propagation within the same line for coordinated nouns:
    //    e.g. "250g rose and 250g pistachio shrikhand tubs"
    //    or   "6 rose and 10 mango cannolis"
    for (let i = lineEndIdx - 1; i >= lineStartIdx; i--) {
      if (!tokens[i].productKey && tokens[i + 1]?.productKey) {
        tokens[i].productKey = tokens[i + 1].productKey;
      }
      if (!tokens[i].shrimisuFormat && tokens[i].productKey === 'shrimisu' && tokens[i + 1]?.shrimisuFormat) {
        tokens[i].shrimisuFormat = tokens[i + 1].shrimisuFormat;
      }
      if (
        !tokens[i].weightGrams &&
        tokens[i].productKey === 'shrikhand_tub' &&
        tokens[i + 1]?.productKey === 'shrikhand_tub' &&
        tokens[i + 1]?.weightGrams
      ) {
        tokens[i].weightGrams = tokens[i + 1].weightGrams;
      }
    }

    // 2. Left-to-Right propagation within the same line for trailing flavours:
    //    e.g. "250g rose shrikhand tub and pistachio" or "250g rose and pistachio shrikhand tubs"
    for (let i = lineStartIdx + 1; i <= lineEndIdx; i++) {
      if (!tokens[i].productKey && tokens[i - 1]?.productKey) {
        tokens[i].productKey = tokens[i - 1].productKey;
      }
      if (
        !tokens[i].weightGrams &&
        tokens[i].productKey === 'shrikhand_tub' &&
        tokens[i - 1]?.productKey === 'shrikhand_tub' &&
        tokens[i - 1]?.weightGrams
      ) {
        tokens[i].weightGrams = tokens[i - 1].weightGrams;
      }
      if (!tokens[i].shrimisuFormat && tokens[i].productKey === 'shrimisu' && tokens[i - 1]?.shrimisuFormat) {
        tokens[i].shrimisuFormat = tokens[i - 1].shrimisuFormat;
      }
    }
  }

  // Final pass: infer remaining missing productKey from strong cues (weights -> shrikhand_tub, honey/chilli -> nut_bars)
  const items = [];
  for (const t of tokens) {
    let productKey = t.productKey;
    if (!productKey) {
      if (t.weightGrams) {
        productKey = 'shrikhand_tub';
      } else if (t.flavourKey === 'honey' || t.flavourKey === 'chilli') {
        productKey = 'nut_bars';
      } else if (t.unitMode === 'box') {
        productKey = 'cannoli';
      } else {
        // Default bare flavour + count (e.g. "10 mango") to cannoli if >= 4, else shrikhand_tub
        productKey = (t.explicitQty || 0) >= 4 ? 'cannoli' : 'cannoli';
      }
    }

    // Filter out accidental noise token that has no flavour and isn't platter and had no explicit product
    if (productKey !== 'platter' && !t.flavourKey && !t.explicitProduct) {
      continue;
    }

    let unitMode = t.unitMode;
    let quantity = t.explicitQty ?? 1;
    let formatKey = null;

    if (productKey === 'cannoli') {
      unitMode = unitMode === 'box' ? 'box' : 'pieces';
      if (unitMode === 'pieces' && t.explicitQty === null) {
        quantity = 6; // e.g. "mango cannolis" with no number -> 1 Box of 6
        unitMode = 'box';
        t.packSize = 6;
      }
    } else if (productKey === 'shrikhand_tub') {
      unitMode = 'tub';
    } else if (productKey === 'shrimisu') {
      formatKey = t.shrimisuFormat || 'cups';
      if (formatKey === 'cups') {
        if (unitMode !== 'pack') {
          unitMode = 'pieces';
          if (t.explicitQty === null) {
            unitMode = 'pack';
            t.packSize = 4;
            quantity = 1;
          }
        }
      } else {
        unitMode = 'unit';
      }
    } else if (productKey === 'nut_bars') {
      if (unitMode === 'pack') {
        t.packSize = t.packSize || 10;
      } else if (t.explicitQty !== null && t.explicitQty >= 10) {
        unitMode = 'pieces';
      } else {
        unitMode = 'pack';
        t.packSize = 10;
      }
    } else if (productKey === 'platter') {
      unitMode = 'unit';
    }

    items.push({
      productKey,
      flavourKey: productKey === 'platter' ? null : t.flavourKey,
      quantity,
      unitMode,
      packSize: t.packSize || null,
      weightGrams: productKey === 'shrikhand_tub' ? t.weightGrams : null,
      formatKey,
      rawSegment: t.rawSegment,
    });
  }

  return items;
}

/**
 * Optional Gemini LLM parser (used automatically when GEMINI_API_KEY is configured,
 * falling back cleanly to the deterministic rule-based parser).
 */
export async function parseOrderTextWithGemini(rawText, apiKey) {
  const prompt = `You extract customer dessert orders for "The Cannoliwalla" into strict JSON.
Products & valid keys:
1. "cannoli" (Traditional Fried Cannolis)
   - unitMode: "pieces" (when customer gives piece count like "10 mango cannolis") OR "box" with packSize (6, 15, 35, or 10/20 for assorted, ONLY when customer explicitly says "box of X").
   - flavours: "og", "rose", "pistachio", "coconut", "cookies_and_cream", "mango", "biscoff", "og_rajbhog", "mango_rajbhog", "rose_rajbhog", "cappuccino", "vanilla", "assorted".
2. "shrikhand_tub" (Shrikhand Tub)
   - unitMode: "tub", weightGrams: 250, 500, or 1000 (null if customer did not specify weight).
   - flavours: "og", "rose", "pistachio", "mango", "cookies_and_cream", "coconut", "og_rajbhog", "mango_rajbhog", "rose_rajbhog", "vanilla", "biscoff".
3. "shrimisu" (ShriMisu)
   - formatKey: "cups" | "small_jar" | "medium_jar" | "small_tub" | "large_tub".
   - If "cups": unitMode is "pieces" (if count of cups given) or "pack" with packSize (4, 6, 8, 16 if pack explicitly stated).
   - flavours: "og", "mango", "rose", "pistachio", "cookies_and_cream", "biscoff", "cappuccino", "vanilla", "assorted".
4. "nut_bars" (Nut bars pack of 10)
   - flavours: "honey", "chilli". unitMode: "pack" (packSize: 10) unless individual bar count >= 10 is stated ("pieces").
5. "platter" (Shrikhand Platter)
   - flavourKey: null, unitMode: "unit".

Important rules:
- Propagate shared product nouns across "and" / "&" / commas (e.g. "250g rose and 250g pistachio shrikhand tubs" = 1x 250g rose shrikhand_tub + 1x 250g pistachio shrikhand_tub).
- "pista" = "pistachio". "traditional" / "classic" / "the og" = "og".
- Do NOT compute prices. Return ONLY JSON: {"items": [{"productKey": "...", "flavourKey": "...", "quantity": 1, "unitMode": "...", "packSize": null, "weightGrams": null, "formatKey": null, "rawSegment": "..."}]}

Customer order message:
"""
${rawText}
"""`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: controller.signal,
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    }),
  });
  clearTimeout(timer);

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }
  const data = await res.json();
  const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = JSON.parse(textOut);
  if (!Array.isArray(parsed?.items)) {
    throw new Error('Invalid JSON structure from Gemini');
  }
  return parsed.items;
}

export async function parseOrderText(
  rawText,
  { geminiApiKey = typeof process !== 'undefined' && process.env ? process.env.GEMINI_API_KEY : '' } = {}
) {
  if (geminiApiKey && String(geminiApiKey).trim()) {
    try {
      const items = await parseOrderTextWithGemini(rawText, String(geminiApiKey).trim());
      if (items.length > 0) {
        return { parserUsed: 'gemini-2.5-flash', items };
      }
    } catch {
      // Seamless fallback to deterministic rule-based parser
    }
  }
  return {
    parserUsed: 'deterministic-nlp',
    items: parseOrderTextRuleBased(rawText),
  };
}
