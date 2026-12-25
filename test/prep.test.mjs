import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SHRIMISU_FORMAT_WEIGHTS,
  normalizeDateYmd,
  normalizeOrderItemsForPrep,
  parseBasesTable,
  parseRecipesTable,
  buildPrepPlan,
  formatShoppingListText,
  formatFullPrepPlanText,
  buildRecipeCards,
  scaleCardIngredients,
  buildOrderRecipeCards,
  formatOrderRecipeCardText,
} from '../lib/prep.mjs';

const SAMPLE_BASES = [
  {
    base_key: 'chakka',
    base_name: 'Chakka (Hung Yogurt)',
    yield_qty: 300,
    yield_unit: 'g',
    ingredient_type: 'raw',
    ingredient_key: 'Raw Yogurt',
    qty: 900,
    unit: 'g',
    buffer_pct: 0,
    notes: 'Strain overnight 12h',
  },
];

const SAMPLE_RECIPES = [
  {
    product_key: 'cannoli',
    flavour_key: 'mango',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'base',
    ingredient_key: 'chakka',
    qty: 120,
    unit: 'g',
    buffer_pct: 0,
    notes: 'Pipe just before delivery',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'mango',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Mango Puree',
    qty: 30,
    unit: 'g',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'mango',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Cannoli Shells',
    qty: 6,
    unit: 'pcs',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'rose',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'base',
    ingredient_key: 'chakka',
    qty: 120,
    unit: 'g',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'rose',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Rose Syrup',
    qty: 60,
    unit: 'g',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'rose',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Cannoli Shells',
    qty: 6,
    unit: 'pcs',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'pistachio',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'base',
    ingredient_key: 'chakka',
    qty: 120,
    unit: 'g',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'pistachio',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Pistachios',
    qty: 80,
    unit: 'g',
    buffer_pct: 0,
    notes: '',
  },
  {
    product_key: 'cannoli',
    flavour_key: 'pistachio',
    format_key: '',
    yield_qty: 6,
    yield_unit: 'pieces',
    ingredient_type: 'raw',
    ingredient_key: 'Cannoli Shells',
    qty: 6,
    unit: 'pcs',
    buffer_pct: 0,
    notes: '',
  },
];

test('scales single order with shared base expansion (chakka <- raw yogurt) and splits all 4 sections', () => {
  const orders = [
    {
      order_id: 'ord_1',
      customer_name: 'Priya',
      delivery_date: '2026-12-27',
      status: 'pending',
      notes: 'Pickup 2pm',
      items: [
        {
          productKey: 'cannoli',
          flavourKey: 'mango',
          quantity: 10,
          unitMode: 'pieces',
          packSize: null,
          weightGrams: null,
          formatKey: null,
        },
      ],
    },
  ];

  const plan = buildPrepPlan(orders, SAMPLE_RECIPES, SAMPLE_BASES, {});
  assert.equal(plan.warnings.length, 0);
  assert.equal(plan.header.orderCount, 1);

  const mangoMix = plan.flavorMixing.find((m) => m.productKey === 'cannoli' && m.flavourKey === 'mango');
  assert.ok(mangoMix);
  assert.equal(mangoMix.totalQty, 10);
  assert.equal(mangoMix.ingredients.find((i) => i.name === 'Chakka (Hung Yogurt)').qty, 200);
  assert.equal(mangoMix.ingredients.find((i) => i.name === 'Mango Puree').qty, 50);
  assert.equal(mangoMix.ingredients.find((i) => i.name === 'Cannoli Shells').qty, 10);

  const chakkaPrep = plan.basePrep.find((b) => b.baseKey === 'chakka');
  assert.ok(chakkaPrep);
  assert.equal(chakkaPrep.totalQty, 200);
  assert.equal(chakkaPrep.inputs.find((i) => i.name === 'Raw Yogurt').qty, 600);

  assert.equal(plan.shoppingList.find((s) => s.name === 'Raw Yogurt').qty, 600);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Mango Puree').qty, 50);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Cannoli Shells').qty, 10);

  assert.equal(plan.orderSplits.length, 1);
  assert.equal(plan.orderSplits[0].customerName, 'Priya');
  assert.equal(plan.orderSplits[0].lines[0].qty, 10);
});

test('bundles multiple orders across flavors, merges shared bases, and preserves per-order split', () => {
  const orders = [
    {
      order_id: 'ord_sarah',
      customer_name: 'Sarah',
      delivery_date: '2026-12-27',
      status: 'pending',
      items: [
        { productKey: 'cannoli', flavourKey: 'mango', quantity: 5, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'rose', quantity: 4, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'pistachio', quantity: 3, unitMode: 'pieces' },
      ],
    },
    {
      order_id: 'ord_raj',
      customer_name: 'Raj',
      delivery_date: '2026-12-27',
      status: 'pending',
      items: [
        { productKey: 'cannoli', flavourKey: 'mango', quantity: 3, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'rose', quantity: 2, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'pistachio', quantity: 3, unitMode: 'pieces' },
      ],
    },
  ];

  const plan = buildPrepPlan(orders, SAMPLE_RECIPES, SAMPLE_BASES, {});
  assert.equal(plan.warnings.length, 0);
  assert.equal(plan.header.orderCount, 2);

  // Total 20 cannolis: 8 Mango, 6 Rose, 6 Pistachio
  assert.equal(plan.flavorMixing.find((m) => m.flavourKey === 'mango').totalQty, 8);
  assert.equal(plan.flavorMixing.find((m) => m.flavourKey === 'rose').totalQty, 6);
  assert.equal(plan.flavorMixing.find((m) => m.flavourKey === 'pistachio').totalQty, 6);

  // Chakka: (8 + 6 + 6) * 20g = 400g -> Raw Yogurt: 1200g
  assert.equal(plan.basePrep.find((b) => b.baseKey === 'chakka').totalQty, 400);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Raw Yogurt').qty, 1200);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Cannoli Shells').qty, 20);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Mango Puree').qty, 40);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Rose Syrup').qty, 60);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Pistachios').qty, 80);

  assert.equal(plan.orderSplits.length, 2);
  assert.equal(plan.orderSplits[0].customerName, 'Sarah');
  assert.equal(plan.orderSplits[1].customerName, 'Raj');
});

test('applies recipe and base buffer_pct consistently across mixing, basePrep, and shoppingList, and rounds <5g spices to 0.1g and pcs via Math.ceil', () => {
  const bufferedRecipes = [
    {
      product_key: 'cannoli',
      flavour_key: 'mango',
      format_key: '',
      yield_qty: 6,
      yield_unit: 'pieces',
      ingredient_type: 'base',
      ingredient_key: 'chakka',
      qty: 120,
      unit: 'g',
      buffer_pct: 10,
    },
    {
      product_key: 'cannoli',
      flavour_key: 'mango',
      format_key: '',
      yield_qty: 6,
      yield_unit: 'pieces',
      ingredient_type: 'raw',
      ingredient_key: 'Saffron',
      qty: 0.3,
      unit: 'g',
      buffer_pct: 10,
    },
    {
      product_key: 'cannoli',
      flavour_key: 'mango',
      format_key: '',
      yield_qty: 6,
      yield_unit: 'pieces',
      ingredient_type: 'raw',
      ingredient_key: 'Cannoli Shells',
      qty: 6,
      unit: 'pcs',
      buffer_pct: 10,
    },
  ];
  const bufferedBases = [
    {
      base_key: 'chakka',
      base_name: 'Chakka (Hung Yogurt)',
      yield_qty: 300,
      yield_unit: 'g',
      ingredient_type: 'raw',
      ingredient_key: 'Raw Yogurt',
      qty: 900,
      unit: 'g',
      buffer_pct: 5,
    },
  ];

  const orders = [
    {
      order_id: 'ord_buf',
      customer_name: 'Asha',
      delivery_date: '2026-12-27',
      items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 6, unitMode: 'pieces' }],
    },
  ];

  const plan = buildPrepPlan(orders, bufferedRecipes, bufferedBases, {});
  const mangoMix = plan.flavorMixing[0];
  // 120 * 1.1 = 132g chakka in mixing AND basePrep
  assert.equal(mangoMix.ingredients.find((i) => i.name === 'Chakka (Hung Yogurt)').qty, 132);
  assert.equal(plan.basePrep[0].totalQty, 132);
  // Raw Yogurt: (132 / 300) * 900 * 1.05 = 415.8 -> 416g
  assert.equal(plan.basePrep[0].inputs[0].qty, 416);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Raw Yogurt').qty, 416);

  // Saffron: 0.3 * 1.1 = 0.33 -> 0.3g (rounded to 0.1g since < 5g)
  assert.equal(mangoMix.ingredients.find((i) => i.name === 'Saffron').qty, 0.3);
  assert.equal(plan.shoppingList.find((s) => s.name === 'Saffron').qty, 0.3);

  // Cannoli Shells: 6 * 1.1 = 6.6 -> Math.ceil = 7 pcs on shopping list
  assert.equal(plan.shoppingList.find((s) => s.name === 'Cannoli Shells').qty, 7);
});

test('normalizes shrimisu jars/tubs with null weightGrams from formatKey and nut_bars pack defaults', () => {
  assert.deepEqual(SHRIMISU_FORMAT_WEIGHTS, {
    small_jar: 110,
    medium_jar: 220,
    small_tub: 250,
    large_tub: 500,
  });

  const normalized = normalizeOrderItemsForPrep([
    { productKey: 'shrimisu', flavourKey: 'mango', formatKey: 'small_jar', unitMode: 'unit', quantity: 2, weightGrams: null },
    { productKey: 'shrimisu', flavourKey: null, formatKey: 'large_tub', unitMode: 'unit', quantity: 1, weightGrams: null },
    { productKey: 'nut_bars', flavourKey: null, unitMode: 'pack', packSize: null, quantity: 2 },
    { productKey: 'nut_bars', flavourKey: 'chilli', unitMode: 'unit', packSize: null, quantity: 1 },
  ]);

  assert.equal(normalized[0].weightGrams, 110);
  assert.equal(normalized[0].demandQty, 220);
  assert.equal(normalized[0].demandUnit, 'grams');

  assert.equal(normalized[1].flavourKey, 'og');
  assert.equal(normalized[1].weightGrams, 500);
  assert.equal(normalized[1].demandQty, 500);
  assert.equal(normalized[1].demandUnit, 'grams');

  assert.equal(normalized[2].flavourKey, 'honey');
  assert.equal(normalized[2].demandQty, 20);
  assert.equal(normalized[2].demandUnit, 'pieces');

  // non-'pieces' nut_bars defaults to pack of 10 (matching pricing.mjs)
  assert.equal(normalized[3].demandQty, 10);
  assert.equal(normalized[3].demandUnit, 'pieces');
});

test('fails loudly with warnings on missing recipe, assorted flavour, dangling base_key, conflicting yield rows, incompatible base units, and cyclic bases', () => {
  const badBases = [
    { base_key: 'cycle_a', base_name: 'Cycle A', yield_qty: 100, yield_unit: 'g', ingredient_type: 'base', ingredient_key: 'cycle_b', qty: 100, unit: 'g' },
    { base_key: 'cycle_b', base_name: 'Cycle B', yield_qty: 100, yield_unit: 'g', ingredient_type: 'base', ingredient_key: 'cycle_a', qty: 100, unit: 'g' },
    { base_key: 'conflict_base', base_name: 'Conflict Base', yield_qty: 300, yield_unit: 'g', ingredient_type: 'raw', ingredient_key: 'Milk', qty: 500, unit: 'ml' },
    { base_key: 'conflict_base', base_name: 'Conflict Base', yield_qty: 400, yield_unit: 'g', ingredient_type: 'raw', ingredient_key: 'Sugar', qty: 50, unit: 'g' },
  ];

  const badRecipes = [
    { product_key: 'cannoli', flavour_key: 'mango', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'base', ingredient_key: 'chaka_typo', qty: 120, unit: 'g' },
    { product_key: 'cannoli', flavour_key: 'rose', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'base', ingredient_key: 'conflict_base', qty: 120, unit: 'ml' },
    { product_key: 'cannoli', flavour_key: 'pistachio', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'base', ingredient_key: 'cycle_a', qty: 100, unit: 'g' },
  ];

  const orders = [
    {
      order_id: 'ord_err',
      customer_name: 'Dev',
      delivery_date: '2026-12-27',
      items: [
        { productKey: 'cannoli', flavourKey: 'biscoff', quantity: 6, unitMode: 'pieces' }, // missing recipe
        { productKey: 'cannoli', flavourKey: 'assorted', quantity: 6, unitMode: 'pieces' }, // assorted
        { productKey: 'cannoli', flavourKey: 'mango', quantity: 6, unitMode: 'pieces' }, // dangling base_key
        { productKey: 'cannoli', flavourKey: 'rose', quantity: 6, unitMode: 'pieces' }, // incompatible unit ml vs g
        { productKey: 'cannoli', flavourKey: 'pistachio', quantity: 6, unitMode: 'pieces' }, // cycle
      ],
    },
  ];

  const plan = buildPrepPlan(orders, badRecipes, badBases, {});
  const messages = plan.warnings.map((w) => w.message.toLowerCase());
  assert.ok(messages.some((m) => m.includes('conflict_base') && m.includes('conflict')));
  assert.ok(messages.some((m) => m.includes('biscoff') && m.includes('missing recipe')));
  assert.ok(messages.some((m) => m.includes('assorted')));
  assert.ok(messages.some((m) => m.includes('chaka_typo')));
  assert.ok(messages.some((m) => m.includes('incompatible unit')));
  assert.ok(messages.some((m) => m.includes('cycle')));

  // Ensure no NaN leaked into shopping list
  for (const item of plan.shoppingList) {
    assert.ok(Number.isFinite(item.qty), `Expected finite qty for ${item.name}`);
  }
});

test('normalizes kg<->g and l<->ml before summing and keeps incompatible raw units separate', () => {
  const recipes = [
    { product_key: 'cannoli', flavour_key: 'mango', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'raw', ingredient_key: 'Raw Yogurt', qty: 0.5, unit: 'kg' },
    { product_key: 'cannoli', flavour_key: 'mango', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'raw', ingredient_key: 'Lemon', qty: 100, unit: 'g' },
    { product_key: 'cannoli', flavour_key: 'rose', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'raw', ingredient_key: 'Raw Yogurt', qty: 250, unit: 'g' },
    { product_key: 'cannoli', flavour_key: 'rose', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'raw', ingredient_key: 'Lemon', qty: 2, unit: 'pcs' },
  ];

  const orders = [
    {
      order_id: 'ord_units',
      customer_name: 'Meera',
      delivery_date: '2026-12-27',
      items: [
        { productKey: 'cannoli', flavourKey: 'mango', quantity: 6, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'rose', quantity: 6, unitMode: 'pieces' },
      ],
    },
  ];

  const plan = buildPrepPlan(orders, recipes, [], {});
  const yogurt = plan.shoppingList.filter((s) => s.name === 'Raw Yogurt');
  assert.equal(yogurt.length, 1);
  assert.equal(yogurt[0].qty, 750);
  assert.equal(yogurt[0].unit, 'g');

  const lemons = plan.shoppingList.filter((s) => s.name === 'Lemon');
  assert.equal(lemons.length, 2);
});

test('normalizeDateYmd handles ISO strings, local Date objects, and invalid values without UTC shift', () => {
  assert.equal(normalizeDateYmd('2026-12-27'), '2026-12-27');
  assert.equal(normalizeDateYmd('2026-12-27T00:00:00.000Z'), '2026-12-27');
  assert.equal(normalizeDateYmd(new Date(2026, 11, 27, 0, 5, 0)), '2026-12-27');
  assert.equal(normalizeDateYmd(''), null);
  assert.equal(normalizeDateYmd('not-a-date'), null);
});

test('formatShoppingListText outputs clean copyable plain text with header, shopping list, and order summary', () => {
  const orders = [
    {
      order_id: 'ord_1',
      customer_name: 'Sarah',
      delivery_date: '2026-12-27',
      items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 6, unitMode: 'pieces' }],
    },
  ];
  const plan = buildPrepPlan(orders, SAMPLE_RECIPES, SAMPLE_BASES, {});
  const text = formatShoppingListText(plan);
  assert.ok(text.includes('SHOPPING LIST'));
  assert.ok(text.includes('Raw Yogurt'));
  assert.ok(text.includes('360 g'));
  assert.ok(text.includes('Sarah'));
});

test('normalizes kg recipe yield_unit to grams and warns on incompatible recipe yield_unit vs order demandUnit', () => {
  const recipes = [
    { product_key: 'shrikhand_tub', flavour_key: 'rose', yield_qty: 1, yield_unit: 'kg', ingredient_type: 'raw', ingredient_key: 'Chakka', qty: 800, unit: 'g' },
    { product_key: 'shrikhand_tub', flavour_key: 'mango', yield_qty: 6, yield_unit: 'pieces', ingredient_type: 'raw', ingredient_key: 'Mango Puree', qty: 100, unit: 'g' },
  ];
  const orders = [
    {
      order_id: 'ord_kg',
      customer_name: 'Ananya',
      delivery_date: '2026-12-27',
      items: [
        { productKey: 'shrikhand_tub', flavourKey: 'rose', quantity: 1, unitMode: 'tub', weightGrams: 500 },
        { productKey: 'shrikhand_tub', flavourKey: 'mango', quantity: 1, unitMode: 'tub', weightGrams: 500 },
      ],
    },
  ];

  const plan = buildPrepPlan(orders, recipes, [], {});
  // 500g order against 1kg (1000g) recipe => 0.5x => 400g Chakka (NOT 400,000g!)
  assert.equal(plan.shoppingList.find((s) => s.name === 'Chakka').qty, 400);
  // Mismatched pieces yield_unit against grams order => warning, excluded from totals
  assert.ok(plan.warnings.some((w) => w.type === 'incompatible_unit' && w.message.toLowerCase().includes('mango')));
  assert.equal(plan.shoppingList.find((s) => s.name === 'Mango Puree'), undefined);
});

test('shrimisu formatKey weight always overrides stale weightGrams after format switch', () => {
  const normalized = normalizeOrderItemsForPrep([
    { productKey: 'shrimisu', flavourKey: 'mango', formatKey: 'large_tub', unitMode: 'unit', quantity: 1, weightGrams: 110 },
    { productKey: 'shrimisu', flavourKey: 'rose', formatKey: 'small_jar', unitMode: 'unit', quantity: 2, weightGrams: 1000 },
  ]);
  assert.equal(normalized[0].weightGrams, 500);
  assert.equal(normalized[0].demandQty, 500);
  assert.equal(normalized[1].weightGrams, 110);
  assert.equal(normalized[1].demandQty, 220);
});

test('parseBasesTable detects single-field yield conflicts and adopts yield when first row leaves it blank', () => {
  const { bases, warnings } = parseBasesTable([
    { base_key: 'b1', base_name: 'Base 1', yield_qty: 300, yield_unit: 'g', ingredient_type: 'raw', ingredient_key: 'Milk', qty: 500, unit: 'ml' },
    { base_key: 'b1', base_name: 'Base 1', yield_qty: 400, yield_unit: '', ingredient_type: 'raw', ingredient_key: 'Sugar', qty: 50, unit: 'g' },
    { base_key: 'b2', base_name: 'Base 2', yield_qty: '', yield_unit: '', ingredient_type: 'raw', ingredient_key: 'Milk', qty: 500, unit: 'ml' },
    { base_key: 'b2', base_name: 'Base 2', yield_qty: 250, yield_unit: 'g', ingredient_type: 'raw', ingredient_key: 'Sugar', qty: 50, unit: 'g' },
  ]);
  assert.ok(warnings.some((w) => w.includes('b1') && w.toLowerCase().includes('conflict')));
  assert.equal(bases.get('b2').yieldQty, 250);
  assert.equal(bases.get('b2').yieldUnit, 'g');
});

test('buildRecipeCards and scaleCardIngredients normalize bases and recipes to any target quantity', () => {
  const { bases, recipes, warnings } = buildRecipeCards(SAMPLE_RECIPES, SAMPLE_BASES, {});
  assert.equal(warnings.length, 0);
  assert.equal(bases.length, 1);
  assert.equal(recipes.length, 3);

  const chakkaCard = bases[0];
  assert.equal(chakkaCard.baseKey, 'chakka');
  // Normalize 300g chakka base -> 100g target => 300g Raw Yogurt
  const scaledBase = scaleCardIngredients(chakkaCard, 100);
  assert.equal(scaledBase.find((i) => i.name === 'Raw Yogurt').qty, 300);

  const mangoCard = recipes.find((r) => r.flavourKey === 'mango');
  assert.ok(mangoCard);
  // Normalize 6-pc Mango Cannoli recipe -> 1 piece => 20g Chakka, 5g Mango Puree, 1 pc Cannoli Shells
  const perOne = scaleCardIngredients(mangoCard, 1);
  assert.equal(perOne.find((i) => i.name === 'Chakka (Hung Yogurt)').qty, 20);
  assert.equal(perOne.find((i) => i.name === 'Mango Puree').qty, 5);
  assert.equal(perOne.find((i) => i.name === 'Cannoli Shells').qty, 1);

  // Normalize to 20 pieces
  const perTwenty = scaleCardIngredients(mangoCard, 20);
  assert.equal(perTwenty.find((i) => i.name === 'Chakka (Hung Yogurt)').qty, 400);
  assert.equal(perTwenty.find((i) => i.name === 'Mango Puree').qty, 100);
  assert.equal(perTwenty.find((i) => i.name === 'Cannoli Shells').qty, 20);
});

test('formatFullPrepPlanText includes Shopping List, Base Prep, Flavor Mixing, and Order Packing Split', () => {
  const orders = [
    {
      order_id: 'ord_full',
      customer_name: 'Sarah',
      delivery_date: '2026-12-27',
      items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 10, unitMode: 'pieces' }],
    },
  ];
  const plan = buildPrepPlan(orders, SAMPLE_RECIPES, SAMPLE_BASES, {});
  const text = formatFullPrepPlanText(plan);
  assert.ok(text.includes('SHOPPING LIST'));
  assert.ok(text.includes('BASE PREP'));
  assert.ok(text.includes('FLAVOR MIXING'));
  assert.ok(text.includes('Mango Cannolis (10 pcs)'));
  assert.ok(text.includes('200 g Chakka (Hung Yogurt)'));
  assert.ok(text.includes('50 g Mango Puree'));
  assert.ok(text.includes('ORDER PACKING SPLIT'));
  assert.ok(text.includes('Sarah'));
});

test('buildOrderRecipeCards produces an independent customized recipe card per order and formats it cleanly', () => {
  const orders = [
    {
      order_id: 'ord_sarah',
      customer_name: 'Sarah',
      delivery_date: '2026-12-27',
      notes: 'No nuts on top',
      items: [
        { productKey: 'cannoli', flavourKey: 'mango', quantity: 6, unitMode: 'pieces' },
        { productKey: 'cannoli', flavourKey: 'rose', quantity: 3, unitMode: 'pieces' },
      ],
    },
    {
      order_id: 'ord_raj',
      customer_name: 'Raj',
      delivery_date: '2026-12-27',
      items: [{ productKey: 'cannoli', flavourKey: 'mango', quantity: 12, unitMode: 'pieces' }],
    },
  ];

  const cards = buildOrderRecipeCards(orders, SAMPLE_RECIPES, SAMPLE_BASES, {});
  assert.equal(cards.length, 2);

  const sarah = cards[0];
  assert.equal(sarah.customerName, 'Sarah');
  // Sarah: 6 Mango (120g chakka, 30g mango puree) + 3 Rose (60g chakka, 30g rose syrup) => 180g chakka -> 540g Raw Yogurt
  assert.equal(sarah.basePrep[0].totalQty, 180);
  assert.equal(sarah.flavorMixing.length, 2);
  assert.equal(sarah.flavorMixing.find((m) => m.flavourKey === 'mango').ingredients.find((i) => i.name === 'Mango Puree').qty, 30);
  assert.equal(sarah.flavorMixing.find((m) => m.flavourKey === 'rose').ingredients.find((i) => i.name === 'Rose Syrup').qty, 30);

  const raj = cards[1];
  assert.equal(raj.customerName, 'Raj');
  // Raj: 12 Mango => 240g chakka, 60g mango puree
  assert.equal(raj.basePrep[0].totalQty, 240);
  assert.equal(raj.flavorMixing.length, 1);
  assert.equal(raj.flavorMixing[0].ingredients.find((i) => i.name === 'Mango Puree').qty, 60);

  const cardText = formatOrderRecipeCardText(sarah);
  assert.ok(cardText.includes('RECIPE CARD: Sarah'));
  assert.ok(cardText.includes('Mango Cannolis (6 pcs)'));
  assert.ok(cardText.includes('Rose Cannolis (3 pcs)'));
  assert.ok(cardText.includes('Chakka (Hung Yogurt): 180 g'));
  assert.ok(cardText.includes('No nuts on top'));
});
