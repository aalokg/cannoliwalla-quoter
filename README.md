# The Cannoliwalla — Order Quoter (Mobile Web App + WhatsApp Bot)

Instant, cent-accurate order calculator synced directly with `https://www.thecannoliwalla.com.au/shop?format=json`.

## Features
- **Live Squarespace Catalog Sync:** Pulls all 5 products and 138 AUD variants directly from Squarespace's JSON feed (with local snapshot fallback).
- **Exact Pack & Pro-Rating Engine:**
  - Automatically splits piece counts into boxes + pro-rated singles (e.g. `10 Mango Cannolis` → `1 × Box of 6 ($20.50)` + `4 × Single pro-rated @ $3.42 ($13.68)` = `$34.18`).
  - Enforces the **6-cannoli minimum order** warning across the order.
  - Handles **ShriMisu™** exact cup packs (`4`, `6`, `8`, `16`), jars, and tubs, **Shrikhand Tubs** (`250gm`, `500gm`, `1Kg`), **Nut Bars** (`Pack of 10`), and **Shrikhand Platter**.
- **Mobile Paste-to-Quote Web App (PWA):** Add to your iPhone/Android home screen, paste any order, tweak items if needed, and tap **Copy Quote** or **Send on WhatsApp**.
- **Private Kitchen Prep & Recipe Calculator:** Save quoted orders (with delivery dates) to your own private Google Sheet, bundle multiple orders into a **Plan-on-a-Page** (Shopping List, Base Prep, Flavor Mixing, Order Packing Split), edit saved orders in-place, and receive automated 3–4 day shopping nudges via Google Calendar + Email. Zero recipes or secrets ever touch this repo. See [docs/kitchen-prep-setup.md](docs/kitchen-prep-setup.md).
- **WhatsApp Bot Webhook (`/api/whatsapp`):** Built-in webhook for both **Twilio WhatsApp Sandbox** (3-minute phone setup) and **Meta WhatsApp Cloud API**.

## Run Locally

```bash
node server.mjs
```

Open `http://localhost:3456` on your computer (or `http://<your-computer-lan-ip>:3456` on your phone over the same Wi-Fi).

## Deploy Free for Anywhere Phone Access + WhatsApp Bot

Deploy this folder to **Render**, **Railway**, or **Fly.io** (Start command: `node server.mjs`, Node 20+).

### Connect WhatsApp Bot

#### Option A: Fast Setup via Twilio WhatsApp Sandbox (3 minutes, no extra SIM)
1. Create a free Twilio account → **Messaging → Try it out → Send a WhatsApp message**.
2. Follow the prompt on your phone to join your sandbox number.
3. In **Sandbox Settings**, set **"When a message comes in"** to:
   `https://<your-deployed-domain>/api/whatsapp` (`HTTP POST`).
4. Forward any customer order message on WhatsApp to the bot number and get an instant itemized AUD reply.

#### Option B: Dedicated Number via Meta WhatsApp Cloud API
1. Create a Meta Developer App with the **WhatsApp** product enabled.
2. Set Webhook URL to `https://<your-deployed-domain>/api/whatsapp` and Verify Token to `WHATSAPP_VERIFY_TOKEN`.
3. Subscribe to `messages` and set environment variables:
   - `WHATSAPP_VERIFY_TOKEN` — your chosen verify string
   - `WHATSAPP_ACCESS_TOKEN` — Meta permanent system user token
   - `WHATSAPP_PHONE_NUMBER_ID` — WhatsApp Business phone number ID
   - `WHATSAPP_ALLOWED_NUMBERS` *(optional)* — comma-separated phone numbers allowed to query the bot (e.g. `61412345678`)
   - `GEMINI_API_KEY` *(optional)* — enables Gemini 2.5 Flash parsing before falling back to the built-in deterministic NLP parser
