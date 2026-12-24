# Kitchen Prep & Recipe Calculator — Design Spec

**Date:** 2026-12-24  
**Project:** `cannoliwalla-quoter`  
**Status:** Approved

---

## 1. Intent & Why

When an order arrives (via WhatsApp, phone call, or website), `cannoliwalla-quoter` already parses the freeform order text and calculates the exact AUD quote. After quoting, however, kitchen prep is completely manual:

- Recipes live on paper at fixed base yields (e.g., 6 cannolis), requiring pen-and-paper scaling for every order (e.g., 10 or 20 cannolis across multiple flavors).
- Shared bases (such as buying raw yogurt and straining it into chakka/hung yogurt before splitting across Mango, Rose, and Pistachio) have to be back-calculated by hand for shopping.
- Shopping reminders for 3–4 days before each delivery date are set manually.

**Primary users:** Two Android phone users (the user's wife as primary day-to-day user, and the user as secondary user). Both need live, shared access to the same private recipes and upcoming orders.

**Success criteria:**
1. Flow directly from a quoted order in `cannoliwalla-quoter` into a saved kitchen order with a delivery date — no double entry.
2. Open a single **Plan-on-a-Page** on an Android phone for either one order or a bundled group of orders (e.g., all Saturday deliveries), showing:
   - **Shopping List** (raw ingredients expanded through shared bases)
   - **Base Prep** (shared bases to make ahead, with raw inputs)
   - **Flavor Mixing** (exact per-bowl weights for each flavor)
   - **Order Packing Split** (exact per-customer breakdown)
3. Receive reliable Android notifications **3–4 days before delivery** with the bundled shopping list for upcoming orders.
4. Keep proprietary recipes **100% private** — never committed to GitHub or exposed in public static JS.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Private, shared recipe and order storage editable by both husband and wife from Android or desktop.
- Two-level (and recursive) recipe scaling: `Raw Ingredients → Shared Bases (with straining/prep yield) → Product/Flavor Recipes`.
- Support all 5 catalog products (`cannoli`, `shrikhand_tub`, `shrimisu`, `nut_bars`, `platter`) via a generic `Product + Flavor` schema so Cannoli recipes can be entered on day one and other products added later with zero code changes.
- Multi-order bundling with combined shopping/base totals and exact per-order packing splits.
- Automated 3–4 day shopping nudge delivered natively to both Android phones via a shared Google Calendar.
- Optional per-recipe/per-base `Buffer %` (e.g., piping-bag wastage) and practical kitchen rounding.

### Non-Goals
- Inventory / pantry stock tracking (deducting what's already in the fridge).
- Ingredient cost / profit margin accounting (COGS).
- Direct Squarespace webhook ingestion or automated WhatsApp bot order creation (manual paste into Quoter remains the entry point for v1).
- In-app recipe CRUD editor (recipes are edited directly in the private Google Sheet).
- Multi-tenant / staff role management beyond the two shared Google accounts.

### Anti-Goals (Failure Conditions)
- **Leaking recipes:** Committing any real recipe, base ratio, or private Sheet ID into the public GitHub repo or static `public/` bundle is a hard failure.
- **Silent wrong math:** Silently dropping a flavor that has no recipe, or silently ignoring an `assorted` flavor without warning, is a hard failure — the UI must warn loudly if any order line is missing a recipe.
- **Breaking existing Quoter:** The existing Quote workflow must continue working identically without requiring Google Sign-In.

---

## 3. Constraints

- **Hosting & Budget:** Must continue deploying as a \$0 static PWA on GitHub Pages (`npm run build:static` → `public/`). No paid servers or databases to maintain.
- **Devices:** Two Android phones; mobile-first layout, one-handed usability in the kitchen.
- **Privacy:** All recipe and order data must be protected by Google account permissions on a private Google Sheet shared exclusively between the two Google accounts.
- **Browser-safe core:** Calculation modules in `lib/` must remain pure zero-dependency ES modules so they work in both Node tests (`node --test`) and the static browser bundle (`public/lib/`).

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Verdict |
|---|---|---|---|
| **Option A: Private Google Sheet + "Kitchen Prep" tab in `cannoliwalla-quoter` + Apps Script Endpoint & Calendar Nudge** | Recipes & orders live in a private Google Sheet shared only with the two accounts. A companion Apps Script attached to that Sheet serves as a tiny private API (locked with a 256-bit secret key stored on the two phones) and runs a daily trigger that bundles orders due within 4 days into a shared Google Calendar event + email digest. | **Pros:** \$0 hosting, zero servers, zero Google Cloud Console setup, 100% private and scoped strictly to that single Sheet, works cleanly in an installed Android standalone PWA with no 1-hour OAuth expiry, atomic writes via `LockService`, wife can edit recipes in Google Sheets anytime. **Cons:** ~1–2s Apps Script cold start; security relies on keeping the Web App URL + secret key private on the two phones (rotatable in 1 click). | **Chosen** |
| **Option B: Private Hosted App + Database (Supabase / Render)** | Login-protected `/kitchen` app backed by a hosted DB, custom in-app recipe editor, and server cron job. | **Pros:** Self-contained UI, scales if hiring staff later. **Cons:** More moving parts, free-tier sleep/pause quirks, requires building and maintaining a full recipe-editor UI upfront. | Rejected (YAGNI) |
| **Option C: Pure Google Sheets (no custom phone UI)** | Formulas + prep tab + daily script entirely inside Google Sheets. | **Pros:** Fastest initial build. **Cons:** Poor mobile UX on Android for pasting WhatsApp orders; loses direct handoff from `cannoliwalla-quoter`'s parser. | Rejected (UX) |

---

## 5. System Design

### 5.1 Privacy, Auth & API Model (Private Apps Script Endpoint)
- The public GitHub repo contains **only generic code** — zero recipes, zero customer data, zero Sheet IDs, zero endpoints, zero tokens.
- The user pastes `apps-script/kitchen-prep.gs` into their private Google Sheet (`Extensions → Apps Script`), runs `setupTemplateSheets()` once (which generates a 256-bit random `API_TOKEN` in `PropertiesService.getScriptProperties()`), and deploys it as a Web App (`Execute as: Me`, `Who has access: Anyone`).
- **Why this beats browser Google Sign-In on Android PWA:**
  - Zero Google Cloud Console / OAuth consent screen setup, no "unverified app" warning, no 1-hour token expiry, and no broken OAuth popups inside Android `display: standalone` PWAs.
  - Scoped **strictly to that single Google Sheet** (never grants broad access to all spreadsheets in Drive).
  - Server-side `LockService.getScriptLock()` guarantees atomic read-modify-write by `order_id` even if someone sorts or inserts rows in Google Sheets.
- **Request Security & CORS:**
  - All API calls use `HTTP POST` with `Content-Type: text/plain;charset=utf-8` (JSON stringified body) to avoid CORS preflight on Apps Script redirects.
  - `token` is sent **only in the POST body** (never in URL query parameters), verified via constant-time comparison against `PropertiesService`. Invalid/missing tokens immediately return `{ ok: false, error: "Unauthorized" }`.
  - One-click `rotateAccessToken()` helper in Apps Script immediately invalidates an old token if a phone is ever lost.
- **Phone Pairing:**
  - Each Android phone stores `{ endpointUrl, apiToken }` in `localStorage` (`cw_kitchen_config`), entered once in the Kitchen Prep connection card (or pasted via a one-time private setup link `#setup=<base64>`, which prompts before overwriting any existing config and immediately strips the hash via `history.replaceState` so it never lingers in browser history or screenshots).
- **API Actions (`doPost`):**
  - `sync`: returns `{ bases, recipes, orders, settings }` in one round-trip.
  - `saveOrder`: creates a new order row (with `RAW` values, strict `YYYY-MM-DD` delivery date) or updates an existing row in-place when `orderId` is provided (under `LockService`).
  - `updateOrderStatus`: locates the row by `order_id` (under `LockService`) and updates `status` (`pending` | `shopped` | `prepped` | `delivered` | `cancelled`).

### 5.2 Private Google Sheet Schema (4 Tabs)

A one-click `setupTemplateSheets()` function in the companion Apps Script creates all 4 tabs with headers, data validation, and placeholder example rows.

#### Tab 1: `Bases`
Defines shared intermediate bases (e.g., straining raw yogurt into chakka, or making a sweetened shrikhand base). Supports multi-level nesting (up to depth 5, with cycle detection).

| Column | Example | Notes |
|---|---|---|
| `base_key` | `chakka` | Stable lowercase key (e.g., `chakka`, `sweet_base`) |
| `base_name` | `Chakka (Hung Yogurt)` | Display label shown in Base Prep |
| `yield_qty` | `300` | Net output produced by this recipe |
| `yield_unit` | `g` | `g`, `ml`, or `pcs` |
| `ingredient_type` | `raw` | `raw` (shopped) or `base` (another `base_key`) |
| `ingredient_key` | `Raw Greek Yogurt` | Display name if `raw`, or `base_key` if `base` |
| `qty` | `900` | Amount of ingredient required for `yield_qty` |
| `unit` | `g` | `g`, `kg`, `ml`, `l`, `pcs` |
| `buffer_pct` | `0` | Optional extra % for prep loss (defaults to `0`) |
| `notes` | `Strain overnight 12h` | Optional prep hint shown on Plan-on-a-Page |

*(Multiple rows share the same `base_key`, one row per ingredient. `yield_qty`, `yield_unit`, and `buffer_pct` are read from the first row for that `base_key`.)*

#### Tab 2: `Recipes`
Defines per-product, per-flavor recipes referencing `cannoliwalla-quoter`'s normalized `productKey` and `flavourKey`.

| Column | Example | Notes |
|---|---|---|
| `product_key` | `cannoli` | Matches `catalog-core.mjs`: `cannoli`, `shrikhand_tub`, `shrimisu`, `nut_bars`, `platter` |
| `flavour_key` | `mango` | Matches `FLAVOUR_DEFS` keys (`mango`, `rose`, `pistachio`, `og`, etc.); blank for `platter` |
| `format_key` | *(blank)* | Optional sub-format (e.g., `cups` vs `small_jar` for `shrimisu`). Blank matches any format. |
| `yield_qty` | `6` | Base yield of the paper recipe (e.g., `6` pieces, or `250` g for tubs) |
| `yield_unit` | `pieces` | `pieces`, `grams`, or `unit` |
| `ingredient_type` | `base` | `base` (matches `Bases.base_key`) or `raw` (direct shopped item) |
| `ingredient_key` | `chakka` | `base_key` or raw ingredient display name |
| `qty` | `120` | Quantity needed for `yield_qty` |
| `unit` | `g` | `g`, `kg`, `ml`, `l`, `pcs` |
| `buffer_pct` | `10` | Optional % buffer (e.g., piping-bag loss; defaults to `0`) |
| `notes` | `Pipe just before delivery` | Optional assembly note |

#### Tab 3: `Orders`
Stores saved orders from the Quoter.

| Column | Example | Notes |
|---|---|---|
| `order_id` | `ord_20261224_a1b2` | Unique ID generated on save |
| `created_at` | `2026-12-24T06:30:00Z` | ISO timestamp |
| `customer_name` | `Sarah` | Required on save |
| `delivery_date` | `2026-12-27` | `YYYY-MM-DD` (required on save) |
| `status` | `pending` | `pending` \| `shopped` \| `prepped` \| `delivered` \| `cancelled` |
| `items_json` | `[{"productKey":"cannoli",...}]` | Exact normalized `currentItems` array from Quoter |
| `items_summary` | `5 Mango, 4 Rose, 3 Pistachio Cannolis` | Human-readable summary for Sheet & Calendar |
| `raw_text` | *(original pasted WhatsApp text)* | Optional reference |
| `notes` | `Pickup 2pm` | Optional delivery/dietary notes |
| `reminder_event_id` | *(populated by Apps Script)* | Calendar event ID for idempotent updates |

#### Tab 4: `Settings`
Key-value config read by both the web app and Apps Script.

| `key` | Default Value | Meaning |
|---|---|---|
| `nudge_days_ahead` | `4` | Lead time window (`[today, today + nudge_days_ahead]`) for `pending` orders to include in the daily shopping nudge |
| `calendar_id` | *(user pastes shared Google Calendar ID)* | Target shared calendar for shopping nudge events |
| `notify_emails` | *(comma-separated emails)* | Recommended co-primary morning email digest for both phones |
| `default_buffer_pct` | `0` | Fallback buffer % when a recipe/base row leaves `buffer_pct` blank |

---

### 5.3 Calculation Engine (`lib/prep.mjs`)

Pure ES module (copied into `public/lib/prep.mjs` and bundled into `apps-script/kitchen-prep.gs` by `scripts/build-static.mjs` so the PWA and Apps Script run the **exact same calculation code**, tested via `node --test`).

1. **Order Item Normalization & Demand Conversion:**
   - Before saving `items_json` from the Quoter, normalize `currentItems` using the same rules as `lib/pricing.mjs` (resolving default `flavourKey` — `honey` for `nut_bars`, `og` for others — and explicit `formatKey`/`weightGrams`/`packSize`).
   - `cannoli`: `unitMode === 'box'` → `quantity * (packSize || 6)` `pieces`; otherwise `quantity` `pieces`.
   - `shrikhand_tub`: `quantity * (weightGrams || 250)` `grams`.
   - `shrimisu`:
     - `formatKey === 'cups'`: `unitMode === 'pack'` → `quantity * (packSize || 4)` `pieces`; otherwise `quantity` `pieces`.
     - Jars/tubs: derive weight from `formatKey` (`small_jar` → `110g`, `medium_jar` → `220g`, `small_tub` → `250g`, `large_tub` → `500g`, matching `lib/catalog-core.mjs`), never falling back blindly to `250g`; multiply by `quantity` (or use `quantity` `unit` if the matching recipe specifies `yield_unit === 'unit'`).
   - `nut_bars`: `unitMode === 'pieces'` → `quantity` `pieces`; otherwise (matching `lib/pricing.mjs`) `quantity * (packSize || 10)` `pieces`.
   - `platter`: `quantity` `unit`.
2. **Recipe & Base Validation (Fail Loudly):**
   - Exact match on `(product_key, flavour_key, format_key)` first, falling back to `(product_key, flavour_key, '')`.
   - Warn loudly in `warnings[]` (never silently drop or guess) on:
     - `flavourKey === 'assorted'` or missing recipe for any `(product_key, flavour_key)`
     - Unknown / misspelled `base_key` referenced in `Recipes` or `Bases`
     - Conflicting non-empty `yield_qty`, `yield_unit`, or `buffer_pct` across rows sharing the same `base_key` or recipe key
     - Incompatible units when a recipe requests a base (e.g., requesting `ml` from a base yielding `g`)
   - Guard against cycles in `Bases` (`visited` set + max depth 5) and surface a descriptive error naming the cyclic `base_key`.
3. **Scaling & Buffer Consistency:**
   - Normalize units (`kg → g`, `l → ml`) **before** computing `neededBaseQty / base.yieldQty`.
   - `effectiveMultiplier = (requestedQty / recipe.yieldQty) * (1 + bufferPct / 100)`.
   - Apply recipe `buffer_pct` consistently across `flavorMixing`, `basePrep`, and `shoppingList` so the Plan-on-a-Page numbers always reconcile (if a bowl has +10% piping buffer, the mixing weight, required chakka base, and raw yogurt to buy all reflect that +10%).
   - Apply `base.buffer_pct` when expanding a base into its child ingredients.
4. **Unit Aggregation & Rounding:**
   - Normalize `kg → g` (`×1000`) and `l → ml` (`×1000`) internally before summing identical ingredients (case-insensitive trimmed ingredient name + normalized unit).
   - If the same raw ingredient appears with incompatible units (e.g., `g` and `pcs`), keep them as separate lines rather than dropping or guessing conversions.
   - Rounding for display:
     - `g` / `ml`: round to nearest `1` when `>= 5`, or nearest `0.1` when `< 5` (for spices like saffron/cardamom).
     - `pcs` / `unit`: `Math.ceil` on the Shopping List (cannot buy fractional shells); exact/1-decimal on Mixing if needed.
5. **Outputs of `buildPrepPlan(orders, recipes, bases, settings)`:**
   - `header`: `{ orderCount, totalItemsSummary, dateRange }`
   - `shoppingList`: sorted array of `{ name, qty, unit, displayQty }` (all raw ingredients expanded across all selected orders)
   - `basePrep`: array of `{ baseKey, baseName, totalQty, unit, inputs: [{ name, qty, unit }], notes }`
   - `flavorMixing`: array of `{ productKey, flavourKey, label, totalQty, unit, ingredients: [{ name, qty, unit, isBase }], notes }`
   - `orderSplits`: array of `{ orderId, customerName, deliveryDate, status, notes, lines: [{ label, qty, unit }] }`
   - `warnings`: array of `{ type, message, orderId, customerName }`

---

### 5.4 UI Flow in `cannoliwalla-quoter` (`public/index.html`)

- **Top Mode Toggle** in the header/top bar: **`Quote`** | **`Kitchen Prep`**.
- **Quote Tab (minimal addition + in-place edit support):**
  - Existing flow untouched; works offline/unconfigured.
  - Add a **"Save to Kitchen Prep"** button alongside Copy Quote / WhatsApp (changes to **"Update Saved Order"** with a clear editing banner + **"Cancel Edit"** button when editing an existing order).
  - Tapping it opens a compact modal/drawer with:
    - Customer Name (text input)
    - Delivery Date (native `<input type="date">`, defaults to next Saturday or tomorrow)
    - Notes (optional)
    - If any item is `assorted`, prompt inline to split it into specific flavors before saving (or allow saving with a warning).
    - If not yet connected, prompts for Endpoint URL + Secret Key right there, then saves/updates the row via `saveOrder` and offers "View Prep Plan".
- **Kitchen Prep Tab:**
  - **Connection Bar:** Shows connected status, Refresh button, and a gear icon to configure/update Endpoint URL + Secret Key (stored in `localStorage`).
  - **Upcoming Orders List:** Filter pills (`Upcoming`, `All`, `Delivered`), grouped by `delivery_date` with a one-tap **"Select day"** checkbox to bundle all orders for that delivery date, individual order checkboxes, an **"Edit in Quoter"** action (loads `items_json`, customer name, delivery date, and notes back into the Quote tab with `editingOrderId` set), and a status selector (`Pending`, `Shopped`, `Prepped`, `Delivered`, `Cancelled`).
  - **Plan-on-a-Page Card** (updates live as orders are checked/unchecked):
    1. **Shopping List** — tap-to-check checkboxes (checked state persisted in `localStorage` keyed by selected order IDs) + **"Copy Shopping List"** button (clean plain-text format for WhatsApp/Google Keep).
    2. **Base Prep** — shows total base weight needed and raw input to strain/prep.
    3. **Flavor Mixing** — per-flavor mixing bowl weights.
    4. **Order Packing Split** — per-customer item counts for boxing/labeling.
  - **Missing Recipe Warnings** rendered at the top of the Plan-on-a-Page in a high-contrast amber banner whenever any selected item lacks a recipe in the Sheet.

---

### 5.5 3–4 Day Shopping Nudge (`apps-script/kitchen-prep.gs`)

- Generated/maintained as a secret-free Google Apps Script file (with `lib/prep.mjs` bundled in by `scripts/build-static.mjs` so there is zero duplicated math) with setup instructions in `docs/kitchen-prep-setup.md`.
- User pastes it once into their private Google Sheet (`Extensions → Apps Script`), runs `setupTemplateSheets()` once, and creates a daily time-driven trigger (e.g., 8:00–9:00 AM local time).
- **Daily run behavior:**
  1. Reads `Settings` (`nudge_days_ahead = 4`, `calendar_id`, `notify_emails`), `Bases`, `Recipes`, and `Orders`.
  2. Finds all `pending` orders whose `delivery_date` falls within **`[today, today + nudge_days_ahead]`** (parsed strictly as local `YYYY-MM-DD` dates in the spreadsheet's timezone, never UTC midnight). Using `[today, today + 4]` instead of a 3-day floor ensures last-minute orders (e.g., booked Thursday for Saturday) are never missed, while marking an order `shopped` stops future nudges.
  3. Groups matching orders by `delivery_date` (each delivery date gets one bundled shopping event; multiple orders for the same date are automatically bundled).
  4. Runs the bundled `buildPrepPlan()` math to generate the Shopping List + Order Summary.
  5. **Idempotent Calendar Sync (handling late additions):** Checks if an event already exists for that delivery date (via `reminder_event_id` or `[CW-SHOP:YYYY-MM-DD]` tag).
     - If found **and still in the future**, updates its title and description.
     - If found **but already in the past** and the bundled order list has changed (e.g., a new Saturday order arrived Wednesday after Tuesday's reminder already fired), creates a **fresh event today** so a new alert actually fires.
     - If all orders for a previously nudged `delivery_date` are now `cancelled`, `shopped`, or rescheduled away (0 `pending` orders left), deletes or marks the future `[CW-SHOP:YYYY-MM-DD]` event cancelled so no stale reminder fires.
     - New events are scheduled for **today at 11:00–11:30 AM** (safely after the 8:00–9:00 AM trigger window so a 30-minute popup reminder is never silently dropped in the past).
  6. **Co-Primary Email Digest:** Because Android shared Google Calendars default to notifications-off for subscribers until enabled per-calendar, `notify_emails` (both husband & wife) is recommended as a co-primary alert (sent only when a reminder is newly created or the bundled order list changes), and `docs/kitchen-prep-setup.md` includes the 2-tap instruction to enable shared-calendar notifications on both Android phones.

---

## 6. Decisions Made by Agent (Reviewable Defaults)

- **Generic `Product + Flavor` recipe schema:** Supports all 5 catalog products from day one so adding non-Cannoli recipes later requires no code changes.
- **Single source of truth for math:** `scripts/build-static.mjs` bundles `lib/prep.mjs` into `apps-script/kitchen-prep.gs` so the PWA and the daily Calendar nudge can never drift out of sync.
- **Buffer & rounding rules:** Optional `buffer_pct` column defaulting to `0%`, applied consistently across `flavorMixing`, `basePrep`, and `shoppingList`; round `g`/`ml` to whole numbers (`0.1` when `< 5`), `Math.ceil` for `pcs` on the Shopping List.
- **Nudge window `[today, today + 4]`:** Covers both the 3–4 day advance nudge and late orders booked 1–2 days before delivery; marking an order `shopped` stops future nudges, and cancelling/moving all orders for a date cleans up any stale future Calendar event.
- **Co-primary email digest + 11:00 AM Calendar event:** Prevents silent Android notification drops from Apps Script's 1-hour trigger window or shared-calendar notification defaults.
- **Strict local `YYYY-MM-DD` date handling:** Avoids UTC-midnight off-by-one bugs in `Australia/Melbourne` and handles both text strings and Sheets Date objects defensively.
- **No endpoint or token in repo:** Stored only in `localStorage` on each phone (optional `#setup=` pairing hash is stripped immediately via `history.replaceState` after confirmation).

---

## 7. What's Left to the Builder

- Exact CSS styling for the new mode switcher, Save-to-Prep drawer, and Plan-on-a-Page cards (matching existing espresso/terracotta/saffron design tokens in `public/index.html`).
- Clean loading/error UX for Apps Script's ~1–2s cold start and offline/unauthorized responses without losing form state.
- Unit tests in `test/prep.test.mjs` covering: linear scaling, multi-level base expansion, cycle detection, multi-order bundling, `assorted` / missing-recipe / dangling-`base_key` / conflicting-yield warnings, `shrimisu` format-to-weight mapping, `nut_bars` pack defaults, unit conversions (`kg↔g`, `l↔ml`), and rounding edge cases.
- Step-by-step non-technical setup guide (`docs/kitchen-prep-setup.md`) covering Google Sheet creation, pasting & deploying `apps-script/kitchen-prep.gs`, setting the daily trigger, enabling shared Google Calendar notifications on both Android phones, and pairing both phones.
