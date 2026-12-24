# Private Kitchen Prep & Recipe Calculator — Setup Guide

This 10-minute one-time setup keeps **100% of your recipes, base ratios, and customer orders private** in your own Google Sheet. Nothing secret ever touches GitHub or the public website.

---

## Step 1: Create Your Private Google Sheet
1. Go to [sheets.new](https://sheets.new) and name the spreadsheet (e.g., **Cannoliwalla Kitchen Prep**).
2. Click **Share** (top right) and share it **only** with your and your wife's Gmail accounts as **Editor**. Leave general access as **Restricted**.
3. Check **File → Settings → Time zone** and confirm it is set to your local timezone (e.g., `(GMT+10:00) Melbourne`).

---

## Step 2: Install the Companion Script & Create the Tabs
1. Inside your Google Sheet, click **Extensions → Apps Script**.
2. In Apps Script, open **Project Settings** (gear icon on the left sidebar) and make sure **Time zone** matches your local timezone (e.g., `(GMT+10:00) Melbourne`) so the 11:00 AM shopping reminders fire at the right local hour.
3. Delete any starter code in `Code.gs`, then copy-paste the entire contents of `apps-script/kitchen-prep.gs` from this repo and click **Save** (floppy disk icon).
3. In the toolbar dropdown at the top, select **`setupTemplateSheets`** and click **Run**.
4. Google will ask you to authorize the script to access **your own** Sheet, Calendar, and Email:
   - Click **Review Permissions** → pick your Google account → click **Advanced** → **Go to Untitled project (unsafe)** → **Allow**.
5. Look at the **Execution Log** at the bottom of the screen and copy your generated **`API_TOKEN`** (keep it private — you'll paste it into your phone in Step 6).
6. Go back to your Google Sheet tab — you will now see 4 ready-to-use tabs: **`Bases`**, **`Recipes`**, **`Orders`**, and **`Settings`**.

---

## Step 3: Deploy the Private Web App Endpoint
1. In Apps Script, click **Deploy → New deployment**.
2. Click the gear icon next to *Select type* and choose **Web app**.
3. Set:
   - **Description:** `Kitchen Prep API`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(access is strictly locked by your 256-bit `API_TOKEN` — any request without that token is rejected immediately)*
4. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

---

## Step 4: Turn On the Daily Shopping Nudge Trigger
1. In Apps Script, click the **Triggers** icon (alarm clock on the left sidebar).
2. Click **+ Add Trigger** (bottom right) and set:
   - **Choose which function to run:** `runDailyShoppingNudge`
   - **Select event source:** `Time-driven`
   - **Select type of time based trigger:** `Day timer`
   - **Select time of day:** `8am to 9am`
3. Click **Save**.

Every morning between 8–9 AM, the script checks all **`pending`** orders due within the next 4 days, bundles them by delivery date, creates/updates an **11:00–11:30 AM** shopping event on your shared Google Calendar, and emails both of you when anything is new or updated.

---

## Step 5: Connect Your Shared Google Calendar & Emails
1. In Google Calendar (web), create a shared calendar (e.g., **Cannoliwalla Kitchen**) and share it with your wife's Gmail (or use your existing shared calendar).
2. Open that calendar's **Settings and sharing → Integrate calendar** and copy its **Calendar ID** (looks like `abc123...@group.calendar.google.com`, or leave `primary` to use your main calendar).
3. In your Google Sheet's **`Settings`** tab:
   - Set `calendar_id` to that Calendar ID.
   - Set `notify_emails` to both of your emails separated by a comma (e.g., `wife@gmail.com, husband@gmail.com`).
4. **Important Android Calendar check (on BOTH phones):**
   - Open the **Google Calendar** app → tap **☰ → Settings** → tap your shared **Cannoliwalla Kitchen** calendar → tap **Default notifications** → add **30 minutes before (Notification)**. *(Shared calendars on Android default to silent until you enable notifications once.)*

---

## Step 6: Pair Both Android Phones
1. Open the Cannoliwalla Quoter app on Phone 1 and tap **🥣 Kitchen Prep → ⚙ Connection**.
2. Paste your **Apps Script Web App URL** and **Private Secret Key (`API_TOKEN`)**, then tap **Save & Connect**.
3. To pair Phone 2 in 5 seconds: tap **🔗 Copy Pairing Link**, send it once privately to your wife (e.g., WhatsApp/SMS), and have her tap it — it saves the connection on her phone and immediately wipes the secret from the browser URL. *(Delete the chat message afterward if you like.)*

---

## Step 7: Enter Your Real Recipes (and Tips)
1. Replace the placeholder example rows in **`Bases`** and **`Recipes`** with your real paper recipes.
   - **`Bases`**: Put shared bases here (e.g., `chakka` yielding `300 g` from `900 g` `Raw Greek Yogurt`). You can even nest bases (up to 5 levels deep).
   - **`Recipes`**: Use `product_key` (`cannoli`, `shrikhand_tub`, `shrimisu`, `nut_bars`, `platter`) and `flavour_key` (`mango`, `rose`, `pistachio`, `og`, `mango_rajbhog`, `rose_rajbhog`, `og_rajbhog`, `cookies_and_cream`, `coconut`, `cappuccino`, `biscoff`, `vanilla`, `honey`, `chilli`).
   - **`buffer_pct`**: Optional column (defaults to `0`). Set e.g. `10` on fillings that lose ~10% in piping bags.
2. **Tip on consistent ingredient spelling:** Use the exact same spelling for raw ingredients across rows (e.g., always `Raw Greek Yogurt` rather than mixing `Yogurt` and `Yoghurt`) so the Shopping List combines them into a single line.
3. **If a phone is ever lost:** Open Apps Script, run **`rotateAccessToken()`**, copy the new token from Execution Log, and update it in **⚙ Connection** on the remaining phone. The lost phone is locked out immediately.
