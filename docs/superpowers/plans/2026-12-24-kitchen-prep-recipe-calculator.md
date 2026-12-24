# Kitchen Prep & Recipe Calculator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a private, two-user Android Kitchen Prep & Recipe Calculator (with multi-order bundling, Plan-on-a-Page, in-place order editing, and automated 3–4 day shopping nudges) to `cannoliwalla-quoter` backed by a private Google Sheet + Apps Script Web App.

**Architecture:** Pure zero-dependency ES modules in `lib/` (`prep.mjs`, `kitchen-client.mjs`) power both the static GitHub Pages PWA (`public/`) and the companion Google Apps Script (`apps-script/kitchen-prep.gs`), which is auto-assembled by `scripts/build-static.mjs` so browser and server math never drift. Recipes, bases, and orders live exclusively in the user's private Google Sheet, accessed via a 256-bit token-protected Apps Script `doPost` endpoint with `LockService` atomic writes and a daily morning shopping-nudge trigger.

**Tech Stack:** Vanilla ES Modules (Node 20+ & modern Android Chrome), `node:test`, static HTML/CSS/JS PWA, Google Apps Script (V8 runtime) + Google Sheets + Google Calendar + MailApp.

**Spec:** `docs/superpowers/specs/2026-12-24-kitchen-prep-recipe-calculator-design.md`

## Global Constraints

- **Zero proprietary data in repo:** Never commit real recipes, base ratios, Sheet IDs, Web App URLs, or API tokens to GitHub or `public/`.
- **Zero external runtime dependencies:** Keep `package.json` dependency-free (`node >= 20`, built-in `node:test`).
- **Static GitHub Pages compatibility:** `npm run build:static` must produce a complete static bundle in `public/` and the assembled `apps-script/kitchen-prep.gs`.
- **Existing Quoter untouched when unconfigured:** The Quote tab must work offline and without any Kitchen Prep setup.
- **Fail loudly:** Never silently drop missing recipes, `assorted` flavors, dangling `base_key` references, or incompatible units; surface explicit warnings.

## Review Focus

1. **`shrimisu` jars/tubs with `weightGrams: null` & `nut_bars` pack defaults:** `parser.mjs` leaves `weightGrams: null` on `shrimisu` jars/tubs and `pricing.mjs` treats non-`pieces` `nut_bars` as packs of 10; `normalizeOrderItemsForPrep` must derive exact weights (`110/220/250/500g`) from `formatKey` and match `pricing.mjs` defaults (pinned in Task 1).
2. **Human-edited Sheet anomalies:** Conflicting `yield_qty`/`yield_unit`/`buffer_pct` across rows of the same `base_key`/recipe, dangling/misspelled `base_key`, cyclic bases (`A → B → A`), and incompatible base units (`ml` requested from a `g` base) must produce clear warnings/errors rather than `NaN` or infinite recursion (pinned in Task 1).
3. **Timezone-safe local `YYYY-MM-DD` date handling:** Dates must parse and compare as calendar dates (never UTC midnight `new Date("2026-12-27")`), handling both ISO strings and Sheets `Date` objects without off-by-one shifts in `Australia/Melbourne` (pinned in Task 1 & Task 3).
4. **Calendar nudge edge cases:** Late orders within 0–2 days of delivery must still be nudged; adding a new order after a previous reminder event is in the past must create a fresh 11:00–11:30 AM event today; cancelling all orders for a nudged date must delete/clean up the future Calendar event (pinned in Task 3).
5. **Pairing hash & auth error safety:** Opening `#setup=...` when already configured must not silently overwrite existing config and must strip the hash via `history.replaceState`; Apps Script `{ ok: false, error: "Unauthorized" }` responses must surface a clear error without losing unsaved form state (pinned in Task 2 & Task 4).

---

### Task 1: Core Recipe Scaling & Bundling Engine

**Files:**
- Create: `lib/prep.mjs`
- Create: `test/prep.test.mjs`
- Modify: `package.json` (`"test": "node --test test/*.test.mjs"`)

**Interfaces:**
- Consumes: normalized item shape from `lib/parser.mjs` (`{ productKey, flavourKey, quantity, unitMode, packSize, weightGrams, formatKey }`) and `FLAVOUR_DEFS` / `getFlavourLabel` logic (kept self-contained or imported cleanly so `scripts/build-static.mjs` can bundle `lib/prep.mjs` into Apps Script without imports).
- Produces:
  - `SHRIMISU_FORMAT_WEIGHTS`: `{ small_jar: 110, medium_jar: 220, small_tub: 250, large_tub: 500 }`
  - `normalizeDateYmd(value)` → `'YYYY-MM-DD'` or `null`
  - `normalizeOrderItemsForPrep(items)` → array of normalized items with explicit `flavourKey`, `unitMode`, `packSize`, `weightGrams`, `formatKey`
  - `parseBasesTable(rows)` → `{ bases: Map<string, BaseDef>, warnings: string[] }`
  - `parseRecipesTable(rows)` → `{ recipes: Map<string, RecipeDef>, warnings: string[] }`
  - `buildPrepPlan(orders, recipeRows, baseRows, settings)` → `{ header, shoppingList, basePrep, flavorMixing, orderSplits, warnings }`
  - `formatShoppingListText(plan)` → plain-text string for clipboard, Calendar, and email

- [ ] **Step 1: Write failing unit tests in `test/prep.test.mjs`**

Cover all core math and Review Focus cases:
1. `test('scales single order with shared base expansion (chakka ← raw yogurt) and splits all 4 sections')`:
   - 10 Mango Cannolis from a 6-cannoli recipe (`120g chakka`, `30g mango puree`, `6 cannoli shells`), where `chakka` yields `300g` from `900g Raw Yogurt`.
   - Asserts `flavorMixing` has `200g chakka`, `50g Mango Puree`, `10 pcs Cannoli Shells`; `basePrep` has `chakka: 200g` from `600g Raw Yogurt`; `shoppingList` has `Raw Yogurt: 600g`, `Mango Puree: 50g`, `Cannoli Shells: 10 pcs`; `orderSplits` has 1 customer entry.
2. `test('bundles multiple orders across flavors, merges shared bases, and preserves per-order split')`:
   - Sarah (5 Mango, 4 Rose, 3 Pistachio) + Raj (3 Mango, 2 Rose, 3 Pistachio) = 20 cannolis total.
   - Asserts combined `shoppingList`, combined `basePrep`, per-flavor `flavorMixing` (8 Mango, 6 Rose, 6 Pistachio), and 2 separate `orderSplits`.
3. `test('applies recipe and base buffer_pct consistently across mixing, basePrep, and shoppingList, and rounds <5g spices to 0.1g and pcs via Math.ceil')`:
   - 10% piping buffer on Mango Cannoli, `0.3g` saffron per 6 pieces, fractional `pcs` on shopping list.
   - Asserts `flavorMixing`, `basePrep`, and `shoppingList` all reconcile with the +10% buffer, saffron rounds to `0.1g` precision, and `pcs` uses `Math.ceil` on `shoppingList`.
4. `test('normalizes shrimisu jars/tubs with null weightGrams from formatKey and nut_bars pack defaults')`:
   - `shrimisu` `small_jar` (`weightGrams: null`, qty 2) → `220g`; `large_tub` (`weightGrams: null`, qty 1) → `500g`; `nut_bars` (`unitMode: 'pack'`, `packSize: null`, qty 2) → `20 pieces`; `flavourKey: null` → defaults to `'honey'` for `nut_bars`, `'og'` for others.
5. `test('fails loudly with warnings on missing recipe, assorted flavour, dangling base_key, conflicting yield rows, incompatible base units, and cyclic bases')`:
   - Verifies each anomaly populates `warnings[]` with descriptive messages and never produces `NaN` or hangs.
6. `test('normalizes kg↔g and l↔ml before summing and keeps incompatible raw units separate')`:
   - `0.5 kg` + `250 g` Raw Yogurt → `750 g`; `100 g` + `2 pcs` Lemon → 2 separate lines.
7. `test('normalizeDateYmd handles ISO strings, local Date objects, and invalid values without UTC shift')`.
8. `test('formatShoppingListText outputs clean copyable plain text with header, shopping list, and order summary')`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/prep.test.mjs`
Expected: FAIL (`Cannot find module '../lib/prep.mjs'`).

- [ ] **Step 3: Implement `lib/prep.mjs`**

Implement pure, zero-import ES module (so it can be bundled verbatim into Apps Script by stripping `export`) with:
- `SHRIMISU_FORMAT_WEIGHTS` constant (`small_jar: 110, medium_jar: 220, small_tub: 250, large_tub: 500`).
- `normalizeDateYmd(value)` handling `YYYY-MM-DD` strings directly via regex and `Date` instances via `getFullYear()/getMonth()/getDate()`.
- `normalizeUnit(qty, unit)` converting `kg → g` (`×1000`), `l`/`liter`/`litre` → `ml` (`×1000`), `piece`/`pieces`/`pc`/`pcs` → `pcs`, `gram`/`grams`/`gm`/`g` → `g`.
- `roundKitchenQty(qty, unit, { isShopping = false })`: `pcs`/`unit` → `isShopping ? Math.ceil(qty - 1e-9) : round1(qty)`; `g`/`ml` → `qty < 5 ? round1(qty) : Math.round(qty)`.
- `parseBasesTable(rows)` & `parseRecipesTable(rows)`: group rows by key, detect conflicting non-empty `yield_qty`/`yield_unit`/`buffer_pct` and emit warnings.
- `buildPrepPlan(orders, recipeRows, baseRows, settings)`:
  - Normalize each order's items via `normalizeOrderItemsForPrep`.
  - Match recipe `(product_key, flavour_key, format_key)` → fallback `(product_key, flavour_key, '')`.
  - Recursively expand `base` ingredients (max depth 5, `visited` set for cycle detection, unit normalization before dividing `neededBaseQty / base.yieldQty`, warning on dangling `base_key` or incompatible units).
  - Aggregate `flavorMixing`, `basePrep`, `shoppingList`, and `orderSplits`, keeping `buffer_pct` consistent across all sections.
- `formatShoppingListText(plan)`: formats header, checklist lines (`- Raw Yogurt: 1,200 g`), and order breakdown.

- [ ] **Step 4: Update `package.json` test script and run all tests**

Modify `package.json` `"test"` to `"node --test test/*.test.mjs"`.
Run: `npm test`
Expected: All existing `quoter.test.mjs` tests and all new `prep.test.mjs` tests PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/prep.mjs test/prep.test.mjs package.json
git commit -m "feat: add recipe scaling, base expansion, and multi-order prep engine"
```

---

### Task 2: Private Apps Script API Client & Phone Pairing Config

**Files:**
- Create: `lib/kitchen-client.mjs`
- Create: `test/kitchen-client.test.mjs`

**Interfaces:**
- Consumes: browser `fetch` (injectable for testing) and `localStorage` (injectable for testing).
- Produces:
  - `KITCHEN_CONFIG_KEY = 'cw_kitchen_config'`
  - `loadKitchenConfig(storage)` → `{ endpointUrl, apiToken } | null`
  - `saveKitchenConfig(config, storage)` → validates HTTPS Apps Script URL & non-empty token, persists JSON
  - `clearKitchenConfig(storage)`
  - `parseSetupHash(hash)` → `{ endpointUrl, apiToken } | null` (parses `#setup=<base64url-json>` safely)
  - `createSetupHash(config)` → `'#setup=...'` (helper for sharing config from phone 1 to phone 2)
  - `createKitchenClient(config, { fetchImpl })` → `{ sync(), saveOrder(orderPayload), updateOrderStatus(orderId, status) }`

- [ ] **Step 1: Write failing unit tests in `test/kitchen-client.test.mjs`**

Test:
1. `test('sends POST with Content-Type text/plain;charset=utf-8 and token in JSON body, never in URL')` — verifies `fetch` URL has no query params, header is `text/plain;charset=utf-8`, body contains `{ action: 'sync', token, ... }`.
2. `test('throws clear Error on { ok: false, error: "Unauthorized" } or non-OK HTTP status')`.
3. `test('saveOrder sends orderId when updating in place and omits it on create')`.
4. `test('updateOrderStatus sends action updateOrderStatus with orderId and status')`.
5. `test('parseSetupHash round-trips createSetupHash and returns null on malformed/non-setup hashes')`.
6. `test('saveKitchenConfig rejects non-HTTPS URLs or empty tokens and loadKitchenConfig reads saved values')`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/kitchen-client.test.mjs`
Expected: FAIL (`Cannot find module '../lib/kitchen-client.mjs'`).

- [ ] **Step 3: Implement `lib/kitchen-client.mjs`**

Implement the exact exported functions above using `fetch(endpointUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: apiToken, ...payload }) })`, parsing JSON response, throwing `new Error(data.error || 'Kitchen API error')` when `!res.ok || !data?.ok`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/kitchen-client.mjs test/kitchen-client.test.mjs
git commit -m "feat: add private Apps Script client and phone pairing config"
```

---

### Task 3: Apps Script Backend, Daily Shopping Nudge & Single-Source-of-Truth Build

**Files:**
- Create: `apps-script/kitchen-prep.template.gs`
- Modify: `scripts/build-static.mjs`
- Create (generated by build): `apps-script/kitchen-prep.gs`
- Create: `test/apps-script-bundle.test.mjs`

**Interfaces:**
- Consumes: `lib/prep.mjs` (bundled into `apps-script/kitchen-prep.gs` by `scripts/build-static.mjs` with `export ` stripped) and `lib/kitchen-client.mjs` (copied to `public/lib/kitchen-client.mjs`).
- Produces:
  - `apps-script/kitchen-prep.gs` exposing Apps Script functions:
    - `setupTemplateSheets()` — idempotently creates `Bases`, `Recipes`, `Orders`, `Settings` tabs with headers, placeholder example rows (clearly marked dummy), data validation on `status`, and generates a 256-bit `API_TOKEN` in `PropertiesService.getScriptProperties()` if not already set (logging token + setup instructions to Execution Log).
    - `rotateAccessToken()` — generates a new 256-bit `API_TOKEN` in `PropertiesService` and logs it.
    - `doPost(e)` — parses JSON body, performs constant-time token check, routes `sync`, `saveOrder` (create or atomic in-place update by `order_id` under `LockService.getScriptLock()`), and `updateOrderStatus` (atomic lookup by `order_id` under `LockService`). Always writes `delivery_date` as plain text (`'YYYY-MM-DD`) so Sheets never auto-reformats it.
    - `runDailyShoppingNudge()` — reads `Settings` (`nudge_days_ahead` default `4`, `calendar_id`, `notify_emails`), `Bases`, `Recipes`, `Orders`; finds `pending` orders with `delivery_date` in `[today, today + nudge_days_ahead]` (local spreadsheet timezone); groups by `delivery_date`; runs bundled `buildPrepPlan()` + `formatShoppingListText()`; idempotently creates/updates `[CW-SHOP:YYYY-MM-DD]` events on the shared Google Calendar at `11:00–11:30 AM` today (creating a fresh event today if an existing event is already in the past and the bundled orders changed; deleting/cancelling future `[CW-SHOP:YYYY-MM-DD]` events if a date drops to 0 pending orders); sends co-primary email digest to `notify_emails` only when newly created or when the bundled order signature changed.

- [ ] **Step 1: Write failing bundle & nudge logic tests in `test/apps-script-bundle.test.mjs`**

Test (loading the generated `apps-script/kitchen-prep.gs` into `node:vm` with mocked `SpreadsheetApp`, `CalendarApp`, `MailApp`, `PropertiesService`, `LockService`, `Utilities`):
1. `test('build:static generates public/lib/prep.mjs, public/lib/kitchen-client.mjs, and syntactically valid apps-script/kitchen-prep.gs with zero real secrets')`.
2. `test('doPost rejects missing or wrong token with { ok: false, error: "Unauthorized" }')`.
3. `test('doPost saveOrder creates a new order and updates an existing order in place by order_id even after rows are re-sorted')`.
4. `test('doPost updateOrderStatus updates the exact row matching order_id')`.
5. `test('runDailyShoppingNudge bundles orders in [today, today+4] into an 11:00-11:30 AM Calendar event and sends co-primary email once')`.
6. `test('runDailyShoppingNudge creates a fresh event today if a new late order arrives after yesterday\'s event is in the past')`.
7. `test('runDailyShoppingNudge deletes future [CW-SHOP:YYYY-MM-DD] event when all orders for that date are cancelled')`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/apps-script-bundle.test.mjs`
Expected: FAIL (`apps-script/kitchen-prep.gs` does not exist yet).

- [ ] **Step 3: Create `apps-script/kitchen-prep.template.gs` and update `scripts/build-static.mjs`**

- Write `apps-script/kitchen-prep.template.gs` with a `// === BUNDLED_PREP_ENGINE ===` marker where `scripts/build-static.mjs` injects `lib/prep.mjs` (with `export ` stripped).
- Update `scripts/build-static.mjs` to:
  1. Copy `lib/prep.mjs` → `public/lib/prep.mjs` and `lib/kitchen-client.mjs` → `public/lib/kitchen-client.mjs`.
  2. Assemble `apps-script/kitchen-prep.gs` from `apps-script/kitchen-prep.template.gs` + `lib/prep.mjs`.

- [ ] **Step 4: Run `npm run build:static` and `npm test`**

Run: `npm run build:static && npm test`
Expected: Build succeeds and all tests (including `apps-script-bundle.test.mjs`) PASS.

- [ ] **Step 5: Commit**

```bash
git add apps-script/kitchen-prep.template.gs apps-script/kitchen-prep.gs scripts/build-static.mjs test/apps-script-bundle.test.mjs public/lib/
git commit -m "feat: add Apps Script backend, daily shopping nudge, and single-source build"
```

---

### Task 4: Kitchen Prep UI & Quoter Handoff in `public/index.html`

**Files:**
- Modify: `public/index.html`

**Interfaces:**
- Consumes:
  - `./lib/prep.mjs` (`normalizeOrderItemsForPrep`, `buildPrepPlan`, `formatShoppingListText`, `normalizeDateYmd`)
  - `./lib/kitchen-client.mjs` (`loadKitchenConfig`, `saveKitchenConfig`, `clearKitchenConfig`, `parseSetupHash`, `createSetupHash`, `createKitchenClient`)
- Produces:
  - Top-level **Quote | Kitchen Prep** tab switcher (existing Quote view remains default and works with zero setup).
  - **"Save to Kitchen Prep"** button in Quote view (switches to **"Update Saved Order"** + editing banner with **"Cancel Edit"** when `editingOrderId` is active) opening an inline drawer/modal for Customer Name, Delivery Date (`<input type="date">`), and Notes, with an explicit warning if any item has `flavourKey === 'assorted'`.
  - **Kitchen Prep** view:
    - Connection/Settings bar (connected indicator, Sync button, Settings toggle for Endpoint URL + Secret Key + "Copy Pairing Link for 2nd Phone" button).
    - `#setup=` URL hash handler on boot: prompts `confirm()` before overwriting an existing config, saves to `localStorage`, and immediately strips the hash via `history.replaceState`.
    - Orders list with filter pills (`Upcoming`, `All`, `Delivered`), grouped by `delivery_date` with a one-tap **"Select day"** checkbox, individual checkboxes, **"Edit in Quoter"** button, and status dropdown (`pending`, `shopped`, `prepped`, `delivered`, `cancelled`).
    - **Plan-on-a-Page** card rendering:
      - High-contrast amber warning banner for any `plan.warnings`
      - **1. Shopping List** with tap-to-check checkboxes persisted in `localStorage` + **"Copy Shopping List"** button
      - **2. Base Prep** (base total + raw inputs + notes)
      - **3. Flavor Mixing** (per-flavor bowl breakdown + notes)
      - **4. Order Packing Split** (per-customer breakdown + notes)

- [ ] **Step 1: Add CSS & HTML structure for mode toggle, Save-to-Prep drawer, and Kitchen Prep view in `public/index.html`**

Match existing CSS custom properties (`--bg`, `--card`, `--espresso`, `--terracotta`, `--saffron`, `--pistachio`, `--border`, `--muted`). Keep mobile-first single-column layout (`max-width: 720px`) with large touch targets for Android kitchen use.

- [ ] **Step 2: Wire JS state, Quoter handoff, in-place Edit in Quoter, `#setup=` pairing handler, and live Plan-on-a-Page rendering in `public/index.html`**

- Ensure `renderPlanOnAPage()` recomputes immediately whenever selected orders change or `sync()` completes.
- Ensure `saveOrder()` preserves form state if the Apps Script endpoint returns an error or network failure.
- Ensure `Edit in Quoter` hydrates `currentItems`, `editingOrderId`, customer name, delivery date, and notes, switches to Quote tab, and runs `requoteFromItems()`.

- [ ] **Step 3: Rebuild static bundle and verify locally**

Run: `npm run build:static && npm test`
Expected: PASS; verify `public/index.html` has no syntax errors and server starts cleanly (`node server.mjs` smoke test or headless script check).

- [ ] **Step 4: Commit**

```bash
git add public/index.html
git commit -m "feat: add Kitchen Prep tab, Save/Edit order handoff, and Plan-on-a-Page UI"
```

---

### Task 5: Non-Technical Setup Guide & End-to-End Verification

**Files:**
- Create: `docs/kitchen-prep-setup.md`
- Modify: `README.md` (add short section linking to Kitchen Prep & setup guide)

- [ ] **Step 1: Write `docs/kitchen-prep-setup.md`**

Plain-language, numbered checklist for husband & wife (~10 minutes total):
1. Create a private Google Sheet and share it **only** with your and your wife's Gmail accounts (Editor).
2. Open **Extensions → Apps Script**, paste the contents of `apps-script/kitchen-prep.gs`, save, and run `setupTemplateSheets()` once (copy the generated `API_TOKEN` from Execution Log).
3. Deploy as Web App (**Deploy → New deployment → Web app**, Execute as: **Me**, Who has access: **Anyone**), copy the Web App URL.
4. Set up the daily shopping nudge trigger (**Triggers → Add Trigger** → `runDailyShoppingNudge`, Time-driven, Day timer, `8am to 9am`).
5. Create/share a Google Calendar (or use an existing shared calendar), paste its Calendar ID and both emails into the `Settings` tab, and enable default notifications for that shared calendar on **both Android phones** (2-tap Android Calendar app instruction).
6. Pair phone 1 (paste Web App URL + Secret Key into Kitchen Prep settings), then tap **Copy Pairing Link** to send once privately to phone 2.
7. Enter your real Bases & Recipes into the private Google Sheet (with a quick note on consistent raw ingredient spelling, e.g., always `Raw Greek Yogurt`, and how `rotateAccessToken()` works if a phone is ever lost).

- [ ] **Step 2: Update `README.md` with a brief Kitchen Prep section linking to `docs/kitchen-prep-setup.md`**

- [ ] **Step 3: Run full test suite, static build, and secret-leak check**

Run:
```bash
npm run build:static && npm test && git status -s
```
Verify:
- All tests pass (0 failures).
- No real recipes, tokens, or Sheet IDs exist anywhere in tracked files.

- [ ] **Step 4: Commit**

```bash
git add docs/kitchen-prep-setup.md README.md
git commit -m "docs: add step-by-step private Kitchen Prep setup guide"
```
