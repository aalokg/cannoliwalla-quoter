// Pure, zero-dependency recipe scaling & multi-order kitchen prep engine.
// Designed to run identically in Node, browser ES modules, and Google Apps Script
// (where `export ` prefixes are stripped at build time by scripts/build-static.mjs).

export const SHRIMISU_FORMAT_WEIGHTS = {
  small_jar: 110,
  medium_jar: 220,
  small_tub: 250,
  large_tub: 500,
};

const PREP_PRODUCT_LABELS = {
  cannoli: 'Cannolis',
  shrikhand_tub: 'Shrikhand Tub',
  shrimisu: 'ShriMisu',
  nut_bars: 'Nut Bars',
  platter: 'Shrikhand Platter',
};

const PREP_FLAVOUR_LABELS = {
  mango_rajbhog: 'Mango Rajbhog',
  rose_rajbhog: 'Rose Rajbhog',
  og_rajbhog: 'The OG Rajbhog',
  cookies_and_cream: 'Cookies & Cream',
  coconut: 'Coconut (Vegan)',
  pistachio: 'Pistachio',
  cappuccino: 'Cappuccino',
  biscoff: 'Biscoff',
  vanilla: 'Vanilla',
  mango: 'Mango',
  rose: 'Rose',
  assorted: 'Assorted',
  og: 'The OG (Traditional)',
  honey: 'Honey',
  chilli: 'Chilli',
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function normalizeDateYmd(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const str = String(value).trim();
  if (!str) return null;
  const isoPrefix = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (isoPrefix) {
    const y = Number(isoPrefix[1]);
    const m = Number(isoPrefix[2]);
    const d = Number(isoPrefix[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${isoPrefix[1]}-${isoPrefix[2]}-${isoPrefix[3]}`;
    }
    return null;
  }
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }
  return null;
}

function normalizeUnit(qty, rawUnit) {
  const u = String(rawUnit || '').trim().toLowerCase();
  const n = Number(qty);
  if (!Number.isFinite(n)) return { qty: NaN, unit: u || 'unit' };
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms') {
    return { qty: n * 1000, unit: 'g' };
  }
  if (u === 'g' || u === 'gm' || u === 'gms' || u === 'gram' || u === 'grams') {
    return { qty: n, unit: 'g' };
  }
  if (u === 'l' || u === 'lt' || u === 'liter' || u === 'liters' || u === 'litre' || u === 'litres') {
    return { qty: n * 1000, unit: 'ml' };
  }
  if (u === 'ml' || u === 'milliliter' || u === 'millilitre') {
    return { qty: n, unit: 'ml' };
  }
  if (u === 'pcs' || u === 'pc' || u === 'piece' || u === 'pieces') {
    return { qty: n, unit: 'pcs' };
  }
  if (u === 'unit' || u === 'units') {
    return { qty: n, unit: 'unit' };
  }
  return { qty: n, unit: u || 'unit' };
}

function normalizeYieldUnit(rawUnit) {
  const u = String(rawUnit || '').trim().toLowerCase();
  if (u === 'pcs' || u === 'pc' || u === 'piece' || u === 'pieces') return 'pieces';
  if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams') return 'grams';
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms') return 'kg';
  if (u === 'ml' || u === 'milliliter' || u === 'millilitre') return 'ml';
  if (u === 'l' || u === 'liter' || u === 'litre') return 'l';
  if (u === 'unit' || u === 'units') return 'unit';
  return u || 'unit';
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function roundKitchenQty(qty, unit, { isShopping = false } = {}) {
  if (!Number.isFinite(qty)) return 0;
  if (unit === 'pcs' || unit === 'unit') {
    if (isShopping) return Math.ceil(qty - 1e-9);
    const nearestInt = Math.round(qty);
    return Math.abs(qty - nearestInt) < 1e-6 ? nearestInt : round1(qty);
  }
  if (qty < 5) {
    return round1(qty);
  }
  return Math.round(qty);
}

function formatQtyDisplay(qty, unit) {
  const formattedNum = Number.isInteger(qty)
    ? qty.toLocaleString('en-AU')
    : qty.toLocaleString('en-AU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${formattedNum} ${unit}`;
}

function getPrepProductLabel(productKey) {
  return PREP_PRODUCT_LABELS[productKey] || productKey || 'Item';
}

function getPrepFlavourLabel(flavourKey) {
  if (!flavourKey) return '';
  return PREP_FLAVOUR_LABELS[flavourKey] || flavourKey;
}

export function normalizeOrderItemsForPrep(items = []) {
  const out = [];
  for (const raw of items || []) {
    if (!raw || !raw.productKey) continue;
    const productKey = String(raw.productKey).trim().toLowerCase();
    const quantity = Math.max(1, Number(raw.quantity) || 1);
    let flavourKey = raw.flavourKey ? String(raw.flavourKey).trim().toLowerCase() : null;
    if (!flavourKey && productKey !== 'platter') {
      flavourKey = productKey === 'nut_bars' ? 'honey' : 'og';
    }

    let unitMode = raw.unitMode || null;
    let packSize = raw.packSize ? Number(raw.packSize) : null;
    let formatKey = raw.formatKey ? String(raw.formatKey).trim().toLowerCase() : null;
    let weightGrams = raw.weightGrams ? Number(raw.weightGrams) : null;

    let demandQty = quantity;
    let demandUnit = 'unit';

    if (productKey === 'cannoli') {
      if (unitMode === 'box') {
        packSize = packSize || 6;
        demandQty = quantity * packSize;
      } else {
        unitMode = 'pieces';
        demandQty = quantity;
      }
      demandUnit = 'pieces';
    } else if (productKey === 'shrikhand_tub') {
      unitMode = 'tub';
      weightGrams = weightGrams || 250;
      demandQty = quantity * weightGrams;
      demandUnit = 'grams';
    } else if (productKey === 'shrimisu') {
      formatKey = formatKey || 'cups';
      if (formatKey === 'cups') {
        if (unitMode === 'pack') {
          packSize = packSize || 4;
          demandQty = quantity * packSize;
        } else {
          unitMode = 'pieces';
          demandQty = quantity;
        }
        demandUnit = 'pieces';
      } else {
        unitMode = 'unit';
        // Format weight from catalog-core always takes precedence over stale weightGrams
        weightGrams = SHRIMISU_FORMAT_WEIGHTS[formatKey] || weightGrams || null;
        if (weightGrams) {
          demandQty = quantity * weightGrams;
          demandUnit = 'grams';
        } else {
          demandQty = quantity;
          demandUnit = 'unit';
        }
      }
    } else if (productKey === 'nut_bars') {
      if (unitMode === 'pieces') {
        demandQty = quantity;
      } else {
        unitMode = 'pack';
        packSize = packSize || 10;
        demandQty = quantity * packSize;
      }
      demandUnit = 'pieces';
    } else if (productKey === 'platter') {
      flavourKey = null;
      unitMode = 'unit';
      demandQty = quantity;
      demandUnit = 'unit';
    }

    out.push({
      productKey,
      flavourKey,
      quantity,
      unitMode,
      packSize,
      weightGrams,
      formatKey,
      demandQty,
      demandUnit,
    });
  }
  return out;
}

function parseOptionalNumber(val) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function parseBasesTable(rows = []) {
  const bases = new Map();
  const warnings = [];

  for (const row of rows || []) {
    const baseKey = String(row.base_key || '').trim().toLowerCase();
    if (!baseKey) continue;

    const yieldQty = parseOptionalNumber(row.yield_qty);
    const rawYieldUnit = String(row.yield_unit || '').trim();
    const normYield = yieldQty !== null ? normalizeUnit(yieldQty, rawYieldUnit || 'g') : null;
    const normUnitOnly = rawYieldUnit ? normalizeUnit(1, rawYieldUnit).unit : null;
    const bufferPct = parseOptionalNumber(row.buffer_pct);
    const baseName = String(row.base_name || '').trim() || baseKey;
    const notes = String(row.notes || '').trim();

    if (!bases.has(baseKey)) {
      const initYield = yieldQty !== null ? normalizeUnit(yieldQty, rawYieldUnit || 'g') : { qty: 0, unit: normUnitOnly || 'g' };
      bases.set(baseKey, {
        baseKey,
        baseName,
        yieldQty: initYield.qty,
        yieldUnit: initYield.unit,
        hasYieldQty: yieldQty !== null,
        hasYieldUnit: Boolean(rawYieldUnit),
        bufferPct,
        notes,
        ingredients: [],
      });
    } else {
      const existing = bases.get(baseKey);
      if (yieldQty !== null) {
        const effUnit = rawYieldUnit ? normYield.unit : existing.yieldUnit;
        const effQty = rawYieldUnit ? normYield.qty : normalizeUnit(yieldQty, existing.yieldUnit).qty;
        if (!existing.hasYieldQty) {
          existing.yieldQty = effQty;
          existing.hasYieldQty = true;
          if (rawYieldUnit) {
            existing.yieldUnit = effUnit;
            existing.hasYieldUnit = true;
          }
        } else if (Math.abs(effQty - existing.yieldQty) > 1e-6 || effUnit !== existing.yieldUnit) {
          warnings.push(
            `Base "${baseKey}" has conflicting yield_qty/yield_unit across rows (using ${existing.yieldQty} ${existing.yieldUnit}).`
          );
        }
      } else if (normUnitOnly) {
        if (!existing.hasYieldUnit) {
          existing.yieldUnit = normUnitOnly;
          existing.hasYieldUnit = true;
        } else if (normUnitOnly !== existing.yieldUnit) {
          warnings.push(
            `Base "${baseKey}" has conflicting yield_unit across rows (using ${existing.yieldUnit}).`
          );
        }
      }
      if (bufferPct !== null && existing.bufferPct !== null && Math.abs(bufferPct - existing.bufferPct) > 1e-6) {
        warnings.push(
          `Base "${baseKey}" has conflicting buffer_pct across rows (using ${existing.bufferPct}%).`
        );
      } else if (bufferPct !== null && existing.bufferPct === null) {
        existing.bufferPct = bufferPct;
      }
      if (notes && !existing.notes) existing.notes = notes;
    }

    const ingKey = String(row.ingredient_key || row.ingredient_name || '').trim();
    const ingQty = parseOptionalNumber(row.qty ?? row.ingredient_qty);
    const ingUnit = String(row.unit || row.ingredient_unit || '').trim() || 'g';
    const ingType = String(row.ingredient_type || 'raw').trim().toLowerCase() === 'base' ? 'base' : 'raw';

    if (ingKey && ingQty !== null && ingQty > 0) {
      const normIng = normalizeUnit(ingQty, ingUnit);
      bases.get(baseKey).ingredients.push({
        type: ingType,
        key: ingType === 'base' ? ingKey.toLowerCase() : ingKey,
        qty: normIng.qty,
        unit: normIng.unit,
      });
    }
  }

  return { bases, warnings };
}

function normalizeRecipeYield(yieldQty, rawYieldUnit) {
  const normUnit = normalizeYieldUnit(rawYieldUnit || 'pieces');
  if (normUnit === 'kg') return { qty: yieldQty * 1000, unit: 'grams' };
  if (normUnit === 'l') return { qty: yieldQty * 1000, unit: 'ml' };
  return { qty: yieldQty, unit: normUnit };
}

export function parseRecipesTable(rows = []) {
  const recipes = new Map();
  const warnings = [];

  for (const row of rows || []) {
    const productKey = String(row.product_key || '').trim().toLowerCase();
    if (!productKey) continue;
    const flavourKey = String(row.flavour_key || '').trim().toLowerCase();
    const formatKey = String(row.format_key || '').trim().toLowerCase();
    const recipeId = `${productKey}|${flavourKey}|${formatKey}`;

    const yieldQty = parseOptionalNumber(row.yield_qty);
    const rawYieldUnit = String(row.yield_unit || '').trim();
    const normYield = yieldQty !== null ? normalizeRecipeYield(yieldQty, rawYieldUnit || 'pieces') : null;
    const normYieldUnit = rawYieldUnit ? normalizeRecipeYield(1, rawYieldUnit).unit : null;
    const bufferPct = parseOptionalNumber(row.buffer_pct);
    const notes = String(row.notes || '').trim();

    if (!recipes.has(recipeId)) {
      const initYield = yieldQty !== null ? normYield : { qty: 0, unit: normYieldUnit || 'pieces' };
      recipes.set(recipeId, {
        recipeId,
        productKey,
        flavourKey,
        formatKey,
        yieldQty: initYield.qty,
        yieldUnit: initYield.unit,
        hasYieldQty: yieldQty !== null,
        hasYieldUnit: Boolean(rawYieldUnit),
        bufferPct,
        notes,
        ingredients: [],
      });
    } else {
      const existing = recipes.get(recipeId);
      if (yieldQty !== null) {
        const eff = rawYieldUnit ? normYield : normalizeRecipeYield(yieldQty, existing.yieldUnit);
        if (!existing.hasYieldQty) {
          existing.yieldQty = eff.qty;
          existing.hasYieldQty = true;
          if (rawYieldUnit) {
            existing.yieldUnit = eff.unit;
            existing.hasYieldUnit = true;
          }
        } else if (Math.abs(eff.qty - existing.yieldQty) > 1e-6 || eff.unit !== existing.yieldUnit) {
          warnings.push(
            `Recipe "${recipeId}" has conflicting yield_qty/yield_unit across rows (using ${existing.yieldQty} ${existing.yieldUnit}).`
          );
        }
      } else if (normYieldUnit) {
        if (!existing.hasYieldUnit) {
          existing.yieldUnit = normYieldUnit;
          existing.hasYieldUnit = true;
        } else if (normYieldUnit !== existing.yieldUnit) {
          warnings.push(
            `Recipe "${recipeId}" has conflicting yield_unit across rows (using ${existing.yieldUnit}).`
          );
        }
      }
      if (bufferPct !== null && existing.bufferPct !== null && Math.abs(bufferPct - existing.bufferPct) > 1e-6) {
        warnings.push(
          `Recipe "${recipeId}" has conflicting buffer_pct across rows (using ${existing.bufferPct}%).`
        );
      } else if (bufferPct !== null && existing.bufferPct === null) {
        existing.bufferPct = bufferPct;
      }
      if (notes && !existing.notes) existing.notes = notes;
    }

    const ingKey = String(row.ingredient_key || row.ingredient_name || '').trim();
    const ingQty = parseOptionalNumber(row.qty);
    const ingUnit = String(row.unit || '').trim() || 'g';
    const ingType = String(row.ingredient_type || 'raw').trim().toLowerCase() === 'base' ? 'base' : 'raw';

    if (ingKey && ingQty !== null && ingQty > 0) {
      const normIng = normalizeUnit(ingQty, ingUnit);
      recipes.get(recipeId).ingredients.push({
        type: ingType,
        key: ingType === 'base' ? ingKey.toLowerCase() : ingKey,
        qty: normIng.qty,
        unit: normIng.unit,
      });
    }
  }

  return { recipes, warnings };
}

function findRecipe(recipesMap, item) {
  const p = item.productKey || '';
  const f = item.flavourKey || '';
  const fmt = item.formatKey || '';
  if (fmt && recipesMap.has(`${p}|${f}|${fmt}`)) {
    return recipesMap.get(`${p}|${f}|${fmt}`);
  }
  if (recipesMap.has(`${p}|${f}|`)) {
    return recipesMap.get(`${p}|${f}|`);
  }
  return null;
}

export function buildPrepPlan(orders = [], recipeRows = [], baseRows = [], settings = {}) {
  const defaultBufferPct = parseOptionalNumber(settings?.default_buffer_pct) ?? 0;
  const warnings = [];
  const warningDedupe = new Set();

  function addWarning(type, message, meta = {}) {
    const key = `${type}|${message}|${meta.orderId || ''}`;
    if (warningDedupe.has(key)) return;
    warningDedupe.add(key);
    warnings.push({ type, message, ...meta });
  }

  const parsedBases = parseBasesTable(baseRows);
  for (const w of parsedBases.warnings) addWarning('base_conflict', w);
  const basesMap = parsedBases.bases;

  const parsedRecipes = parseRecipesTable(recipeRows);
  for (const w of parsedRecipes.warnings) addWarning('recipe_conflict', w);
  const recipesMap = parsedRecipes.recipes;

  const shoppingAcc = new Map(); // `${name.toLowerCase()}|${unit}` -> { name, qty, unit }
  const baseAcc = new Map(); // baseKey -> { baseKey, baseName, totalQty, unit, notes, inputs: Map }
  const mixingAcc = new Map(); // `${productKey}|${flavourKey}|${formatKey}|${demandUnit}` -> { ... }
  const orderSplits = [];
  const dates = new Set();
  const productTotals = new Map();

  function addShopping(name, qty, unit) {
    if (!Number.isFinite(qty) || qty <= 0) return;
    const key = `${name.trim().toLowerCase()}|${unit}`;
    if (!shoppingAcc.has(key)) {
      shoppingAcc.set(key, { name: name.trim(), qty: 0, unit });
    }
    shoppingAcc.get(key).qty += qty;
  }

  function expandBase(baseKey, neededQty, neededUnit, visited, depth) {
    if (depth > 5 || visited.has(baseKey)) {
      addWarning('base_cycle', `Cycle detected while expanding base "${baseKey}".`);
      return;
    }
    const base = basesMap.get(baseKey);
    if (!base) {
      addWarning('missing_base', `Unknown base_key "${baseKey}" referenced in recipe/base.`);
      return;
    }
    if (!Number.isFinite(base.yieldQty) || base.yieldQty <= 0) {
      addWarning('invalid_base', `Base "${baseKey}" has invalid yield_qty.`);
      return;
    }
    const normNeeded = normalizeUnit(neededQty, neededUnit);
    if (normNeeded.unit !== base.yieldUnit) {
      addWarning(
        'incompatible_unit',
        `Incompatible unit for base "${baseKey}": requested "${normNeeded.unit}" but base yields "${base.yieldUnit}".`
      );
      return;
    }

    if (!baseAcc.has(baseKey)) {
      baseAcc.set(baseKey, {
        baseKey,
        baseName: base.baseName,
        totalQty: 0,
        unit: base.yieldUnit,
        notes: base.notes || '',
        inputs: new Map(),
      });
    }
    const baseEntry = baseAcc.get(baseKey);
    baseEntry.totalQty += normNeeded.qty;

    const baseBuffer = base.bufferPct !== null ? base.bufferPct : defaultBufferPct;
    const multiplier = (normNeeded.qty / base.yieldQty) * (1 + baseBuffer / 100);

    const nextVisited = new Set(visited);
    nextVisited.add(baseKey);

    for (const ing of base.ingredients) {
      const scaledQty = ing.qty * multiplier;
      if (ing.type === 'base') {
        const childBase = basesMap.get(ing.key);
        const childLabel = childBase ? childBase.baseName : ing.key;
        const inKey = `${childLabel.toLowerCase()}|${ing.unit}`;
        if (!baseEntry.inputs.has(inKey)) {
          baseEntry.inputs.set(inKey, { name: childLabel, qty: 0, unit: ing.unit, isBase: true });
        }
        baseEntry.inputs.get(inKey).qty += scaledQty;
        expandBase(ing.key, scaledQty, ing.unit, nextVisited, depth + 1);
      } else {
        const inKey = `${ing.key.toLowerCase()}|${ing.unit}`;
        if (!baseEntry.inputs.has(inKey)) {
          baseEntry.inputs.set(inKey, { name: ing.key, qty: 0, unit: ing.unit, isBase: false });
        }
        baseEntry.inputs.get(inKey).qty += scaledQty;
        addShopping(ing.key, scaledQty, ing.unit);
      }
    }
  }

  for (const order of orders || []) {
    const orderId = order.order_id || order.orderId || '';
    const customerName = order.customer_name || order.customerName || 'Customer';
    const deliveryDate = normalizeDateYmd(order.delivery_date || order.deliveryDate);
    if (deliveryDate) dates.add(deliveryDate);

    let rawItems = order.items;
    if (!rawItems && order.items_json) {
      try {
        rawItems = typeof order.items_json === 'string' ? JSON.parse(order.items_json) : order.items_json;
      } catch {
        addWarning('invalid_order', `Could not parse items_json for ${customerName}.`, { orderId, customerName });
        rawItems = [];
      }
    }

    const normalizedItems = normalizeOrderItemsForPrep(rawItems || []);
    const splitLines = [];

    for (const item of normalizedItems) {
      const prodLabel = getPrepProductLabel(item.productKey);
      const flavLabel = getPrepFlavourLabel(item.flavourKey);
      const lineLabel = flavLabel ? `${flavLabel} ${prodLabel}` : prodLabel;
      const displayUnit = item.demandUnit === 'pieces' ? 'pcs' : item.demandUnit === 'grams' ? 'g' : 'unit';

      splitLines.push({
        productKey: item.productKey,
        flavourKey: item.flavourKey,
        label: lineLabel,
        qty: item.demandQty,
        unit: displayUnit,
      });

      const ptKey = `${prodLabel}|${displayUnit}`;
      productTotals.set(ptKey, (productTotals.get(ptKey) || 0) + item.demandQty);

      if (item.flavourKey === 'assorted') {
        addWarning(
          'assorted_flavour',
          `${customerName}: "${lineLabel}" (${item.demandQty} ${displayUnit}) is Assorted — split into specific flavours for accurate prep totals.`,
          { orderId, customerName }
        );
        continue;
      }

      const recipe = findRecipe(recipesMap, item);
      if (!recipe) {
        addWarning(
          'missing_recipe',
          `${customerName}: Missing recipe for ${lineLabel} (${item.productKey} / ${item.flavourKey || 'standard'}) — excluded from ingredient totals.`,
          { orderId, customerName }
        );
        continue;
      }

      if (!Number.isFinite(recipe.yieldQty) || recipe.yieldQty <= 0) {
        addWarning('invalid_recipe', `Recipe "${recipe.recipeId}" has invalid yield_qty.`, { orderId, customerName });
        continue;
      }

      // Support recipe yielding `unit` for jars/tubs even when item.demandUnit is `grams`
      let effectiveDemand = item.demandQty;
      if (recipe.yieldUnit === 'unit' && item.demandUnit === 'grams') {
        effectiveDemand = item.quantity;
      } else if (recipe.yieldUnit !== item.demandUnit) {
        addWarning(
          'incompatible_unit',
          `${customerName}: Incompatible unit for ${lineLabel} — order is in "${item.demandUnit}" but recipe yield_unit is "${recipe.yieldUnit}". Excluded from totals.`,
          { orderId, customerName }
        );
        continue;
      }

      const recipeBuffer = recipe.bufferPct !== null ? recipe.bufferPct : defaultBufferPct;
      const multiplier = (effectiveDemand / recipe.yieldQty) * (1 + recipeBuffer / 100);

      const mixKey = `${item.productKey}|${item.flavourKey || ''}|${recipe.formatKey || ''}|${displayUnit}`;
      if (!mixingAcc.has(mixKey)) {
        mixingAcc.set(mixKey, {
          productKey: item.productKey,
          flavourKey: item.flavourKey,
          formatKey: recipe.formatKey || null,
          label: lineLabel,
          totalQty: 0,
          unit: displayUnit,
          notes: recipe.notes || '',
          ingredients: new Map(),
        });
      }
      const mixEntry = mixingAcc.get(mixKey);
      mixEntry.totalQty += item.demandQty;

      for (const ing of recipe.ingredients) {
        const scaledQty = ing.qty * multiplier;
        if (ing.type === 'base') {
          const baseObj = basesMap.get(ing.key);
          const ingLabel = baseObj ? baseObj.baseName : ing.key;
          const mIngKey = `${ingLabel.toLowerCase()}|${ing.unit}`;
          if (!mixEntry.ingredients.has(mIngKey)) {
            mixEntry.ingredients.set(mIngKey, { name: ingLabel, qty: 0, unit: ing.unit, isBase: true });
          }
          mixEntry.ingredients.get(mIngKey).qty += scaledQty;
          expandBase(ing.key, scaledQty, ing.unit, new Set(), 0);
        } else {
          const mIngKey = `${ing.key.toLowerCase()}|${ing.unit}`;
          if (!mixEntry.ingredients.has(mIngKey)) {
            mixEntry.ingredients.set(mIngKey, { name: ing.key, qty: 0, unit: ing.unit, isBase: false });
          }
          mixEntry.ingredients.get(mIngKey).qty += scaledQty;
          addShopping(ing.key, scaledQty, ing.unit);
        }
      }
    }

    orderSplits.push({
      orderId,
      customerName,
      deliveryDate,
      status: order.status || 'pending',
      notes: order.notes || '',
      lines: splitLines,
    });
  }

  const shoppingList = Array.from(shoppingAcc.values())
    .map((entry) => {
      const qty = roundKitchenQty(entry.qty, entry.unit, { isShopping: true });
      return {
        name: entry.name,
        qty,
        unit: entry.unit,
        displayQty: formatQtyDisplay(qty, entry.unit),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const basePrep = Array.from(baseAcc.values()).map((b) => {
    const totalQty = roundKitchenQty(b.totalQty, b.unit);
    const inputs = Array.from(b.inputs.values()).map((inp) => {
      const q = roundKitchenQty(inp.qty, inp.unit);
      return {
        name: inp.name,
        qty: q,
        unit: inp.unit,
        displayQty: formatQtyDisplay(q, inp.unit),
        isBase: inp.isBase,
      };
    });
    return {
      baseKey: b.baseKey,
      baseName: b.baseName,
      totalQty,
      unit: b.unit,
      displayQty: formatQtyDisplay(totalQty, b.unit),
      inputs,
      notes: b.notes,
    };
  });

  const flavorMixing = Array.from(mixingAcc.values()).map((m) => {
    const ingredients = Array.from(m.ingredients.values()).map((ing) => {
      const q = roundKitchenQty(ing.qty, ing.unit);
      return {
        name: ing.name,
        qty: q,
        unit: ing.unit,
        displayQty: formatQtyDisplay(q, ing.unit),
        isBase: ing.isBase,
      };
    });
    return {
      productKey: m.productKey,
      flavourKey: m.flavourKey,
      formatKey: m.formatKey,
      label: m.label,
      totalQty: m.totalQty,
      unit: m.unit,
      ingredients,
      notes: m.notes,
    };
  });

  const sortedDates = Array.from(dates).sort();
  const dateRange =
    sortedDates.length === 0
      ? 'No date'
      : sortedDates.length === 1
      ? sortedDates[0]
      : `${sortedDates[0]} to ${sortedDates[sortedDates.length - 1]}`;

  const totalItemsSummary = Array.from(productTotals.entries())
    .map(([k, qty]) => {
      const [prod, unit] = k.split('|');
      return `${qty}${unit === 'g' ? 'g' : ''} ${prod}`;
    })
    .join(', ');

  return {
    header: {
      orderCount: (orders || []).length,
      totalItemsSummary: totalItemsSummary || 'No items',
      dateRange,
    },
    shoppingList,
    basePrep,
    flavorMixing,
    orderSplits,
    warnings,
  };
}

export function formatShoppingListText(plan) {
  if (!plan) return '';
  const lines = [];
  const h = plan.header || {};
  lines.push(`PREP PLAN: ${h.dateRange || 'Upcoming'} (${h.orderCount || 0} order${h.orderCount === 1 ? '' : 's'} · ${h.totalItemsSummary || ''})`);
  lines.push('');

  if (plan.warnings?.length) {
    lines.push('WARNINGS:');
    for (const w of plan.warnings) {
      lines.push(`! ${w.message}`);
    }
    lines.push('');
  }

  lines.push('SHOPPING LIST:');
  if (!plan.shoppingList?.length) {
    lines.push('- (No raw ingredients calculated)');
  } else {
    for (const item of plan.shoppingList) {
      lines.push(`[ ] ${item.name}: ${item.displayQty || formatQtyDisplay(item.qty, item.unit)}`);
    }
  }

  if (plan.basePrep?.length) {
    lines.push('');
    lines.push('BASE PREP:');
    for (const b of plan.basePrep) {
      const inputStr = b.inputs.map((i) => `${i.displayQty} ${i.name}`).join(' + ');
      lines.push(`- ${b.baseName}: ${b.displayQty}${inputStr ? ` <- ${inputStr}` : ''}`);
    }
  }

  if (plan.orderSplits?.length) {
    lines.push('');
    lines.push('ORDERS INCLUDED:');
    for (const o of plan.orderSplits) {
      const itemsStr = o.lines.map((l) => `${l.qty}${l.unit === 'g' ? 'g' : 'x'} ${l.label}`).join(', ');
      lines.push(`- ${o.customerName}${o.deliveryDate ? ` (${o.deliveryDate})` : ''}: ${itemsStr}`);
    }
  }

  return lines.join('\n');
}

export function formatFullPrepPlanText(plan) {
  if (!plan) return '';
  const lines = [];
  const h = plan.header || {};
  lines.push(`FULL PREP PLAN: ${h.dateRange || 'Upcoming'} (${h.orderCount || 0} order${h.orderCount === 1 ? '' : 's'} · ${h.totalItemsSummary || ''})`);
  lines.push('');

  if (plan.warnings?.length) {
    lines.push('WARNINGS:');
    for (const w of plan.warnings) {
      lines.push(`! ${w.message}`);
    }
    lines.push('');
  }

  lines.push('1. SHOPPING LIST:');
  if (!plan.shoppingList?.length) {
    lines.push('- (No raw ingredients calculated)');
  } else {
    for (const item of plan.shoppingList) {
      lines.push(`[ ] ${item.name}: ${item.displayQty || formatQtyDisplay(item.qty, item.unit)}`);
    }
  }

  if (plan.basePrep?.length) {
    lines.push('');
    lines.push('2. BASE PREP:');
    for (const b of plan.basePrep) {
      const inputStr = b.inputs.map((i) => `${i.displayQty} ${i.name}`).join(' + ');
      lines.push(`- ${b.baseName}: ${b.displayQty}${inputStr ? ` <- ${inputStr}` : ''}`);
      if (b.notes) lines.push(`  Note: ${b.notes}`);
    }
  }

  if (plan.flavorMixing?.length) {
    lines.push('');
    lines.push('3. FLAVOR MIXING (PER BOWL):');
    for (const m of plan.flavorMixing) {
      const ingStr = m.ingredients.map((i) => `${i.displayQty} ${i.name}`).join(', ');
      lines.push(`- ${m.label} (${m.totalQty} ${m.unit}): ${ingStr}`);
      if (m.notes) lines.push(`  Note: ${m.notes}`);
    }
  }

  if (plan.orderSplits?.length) {
    lines.push('');
    lines.push('4. ORDER PACKING SPLIT:');
    for (const o of plan.orderSplits) {
      const itemsStr = o.lines.map((l) => `${l.qty}${l.unit === 'g' ? 'g' : 'x'} ${l.label}`).join(', ');
      lines.push(`- ${o.customerName}${o.deliveryDate ? ` (${o.deliveryDate})` : ''}: ${itemsStr}`);
      if (o.notes) lines.push(`  Note: ${o.notes}`);
    }
  }

  return lines.join('\n');
}

export function buildRecipeCards(recipeRows = [], baseRows = [], settings = {}) {
  const defaultBufferPct = parseOptionalNumber(settings?.default_buffer_pct) ?? 0;
  const parsedBases = parseBasesTable(baseRows);
  const parsedRecipes = parseRecipesTable(recipeRows);
  const warnings = [...parsedBases.warnings, ...parsedRecipes.warnings];

  const bases = Array.from(parsedBases.bases.values())
    .filter((b) => Number.isFinite(b.yieldQty) && b.yieldQty > 0)
    .map((b) => ({
      kind: 'base',
      id: `base:${b.baseKey}`,
      baseKey: b.baseKey,
      label: b.baseName,
      yieldQty: b.yieldQty,
      yieldUnit: b.yieldUnit,
      bufferPct: b.bufferPct !== null ? b.bufferPct : defaultBufferPct,
      notes: b.notes || '',
      ingredients: b.ingredients.map((ing) => {
        const childBase = ing.type === 'base' ? parsedBases.bases.get(ing.key) : null;
        return {
          name: childBase ? childBase.baseName : ing.key,
          qty: ing.qty,
          unit: ing.unit,
          isBase: ing.type === 'base',
        };
      }),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const recipes = Array.from(parsedRecipes.recipes.values())
    .filter((r) => Number.isFinite(r.yieldQty) && r.yieldQty > 0)
    .map((r) => {
      const prodLabel = getPrepProductLabel(r.productKey);
      const flavLabel = getPrepFlavourLabel(r.flavourKey);
      const fmtSuffix = r.formatKey ? ` (${r.formatKey.replace(/_/g, ' ')})` : '';
      const label = `${flavLabel ? `${flavLabel} ` : ''}${prodLabel}${fmtSuffix}`;
      return {
        kind: 'recipe',
        id: `recipe:${r.recipeId}`,
        recipeId: r.recipeId,
        productKey: r.productKey,
        flavourKey: r.flavourKey,
        formatKey: r.formatKey || null,
        label,
        yieldQty: r.yieldQty,
        yieldUnit: r.yieldUnit,
        bufferPct: r.bufferPct !== null ? r.bufferPct : defaultBufferPct,
        notes: r.notes || '',
        ingredients: r.ingredients.map((ing) => {
          const baseObj = ing.type === 'base' ? parsedBases.bases.get(ing.key) : null;
          return {
            name: baseObj ? baseObj.baseName : ing.key,
            qty: ing.qty,
            unit: ing.unit,
            isBase: ing.type === 'base',
          };
        }),
      };
    })
    .sort((a, b) => a.productKey.localeCompare(b.productKey) || a.label.localeCompare(b.label));

  return { bases, recipes, warnings };
}

export function scaleCardIngredients(card, targetQty, { includeBuffer = false } = {}) {
  if (!card || !Number.isFinite(card.yieldQty) || card.yieldQty <= 0) return [];
  const safeTarget = Number(targetQty);
  if (!Number.isFinite(safeTarget) || safeTarget <= 0) return [];
  const bufFactor = includeBuffer ? 1 + (Number(card.bufferPct) || 0) / 100 : 1;
  const multiplier = (safeTarget / card.yieldQty) * bufFactor;

  return (card.ingredients || []).map((ing) => {
    const scaled = roundKitchenQty(ing.qty * multiplier, ing.unit, { isShopping: false });
    return {
      name: ing.name,
      qty: scaled,
      unit: ing.unit,
      displayQty: formatQtyDisplay(scaled, ing.unit),
      isBase: Boolean(ing.isBase),
    };
  });
}

export function buildOrderRecipeCards(orders = [], recipeRows = [], baseRows = [], settings = {}) {
  return (orders || []).map((order) => {
    const singlePlan = buildPrepPlan([order], recipeRows, baseRows, settings);
    const split = singlePlan.orderSplits[0] || {
      orderId: order.order_id || order.orderId || '',
      customerName: order.customer_name || order.customerName || 'Customer',
      deliveryDate: normalizeDateYmd(order.delivery_date || order.deliveryDate),
      status: order.status || 'pending',
      notes: order.notes || '',
      lines: [],
    };
    return {
      orderId: split.orderId,
      customerName: split.customerName,
      deliveryDate: split.deliveryDate,
      status: split.status,
      notes: split.notes,
      lines: split.lines,
      totalItemsSummary: singlePlan.header.totalItemsSummary,
      basePrep: singlePlan.basePrep,
      flavorMixing: singlePlan.flavorMixing,
      shoppingList: singlePlan.shoppingList,
      warnings: singlePlan.warnings,
    };
  });
}

export function formatOrderRecipeCardText(orderCard) {
  if (!orderCard) return '';
  const lines = [];
  lines.push(
    `RECIPE CARD: ${orderCard.customerName}${orderCard.deliveryDate ? ` (${orderCard.deliveryDate})` : ''} · ${orderCard.totalItemsSummary || ''}`
  );
  if (orderCard.notes) {
    lines.push(`Note: ${orderCard.notes}`);
  }
  lines.push('');

  if (orderCard.basePrep?.length) {
    lines.push('BASE PREP:');
    for (const b of orderCard.basePrep) {
      const inputStr = b.inputs.map((i) => `${i.displayQty} ${i.name}`).join(' + ');
      lines.push(`- ${b.baseName}: ${b.displayQty}${inputStr ? ` <- ${inputStr}` : ''}`);
    }
    lines.push('');
  }

  lines.push('INGREDIENTS BY FLAVOUR:');
  if (!orderCard.flavorMixing?.length) {
    lines.push('- (No matching recipes found)');
  } else {
    for (const m of orderCard.flavorMixing) {
      lines.push(`• ${m.label} (${m.totalQty} ${m.unit})`);
      for (const ing of m.ingredients) {
        lines.push(`  - ${ing.name}: ${ing.displayQty}${ing.isBase ? ' (base)' : ''}`);
      }
      if (m.notes) lines.push(`  Note: ${m.notes}`);
    }
  }

  return lines.join('\n');
}
