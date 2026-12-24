/**
 * The Cannoliwalla — Private Kitchen Prep Backend & Shopping Nudge
 * Paste this entire file into your private Google Sheet's Extensions -> Apps Script.
 * Contains ZERO real recipes, ZERO customer data, and ZERO secrets.
 */

// === BUNDLED_PREP_ENGINE ===

const SHEET_NAMES = {
  BASES: 'Bases',
  RECIPES: 'Recipes',
  ORDERS: 'Orders',
  SETTINGS: 'Settings',
};

const VALID_STATUSES = ['pending', 'shopped', 'prepped', 'delivered', 'cancelled'];

function generateRandomToken_() {
  const seed = Utilities.getUuid() + ':' + Utilities.getUuid() + ':' + Date.now() + ':' + Math.random();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  return Utilities.base64EncodeWebSafe(digest).replace(/=+$/, '');
}

function constantTimeEqual_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function setupTemplateSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Bases tab
  let basesSheet = ss.getSheetByName(SHEET_NAMES.BASES);
  if (!basesSheet) {
    basesSheet = ss.insertSheet(SHEET_NAMES.BASES);
    basesSheet.appendRow([
      'base_key',
      'base_name',
      'yield_qty',
      'yield_unit',
      'ingredient_type',
      'ingredient_key',
      'qty',
      'unit',
      'buffer_pct',
      'notes',
    ]);
    // Placeholder example row — replace with your real private base ratios
    basesSheet.appendRow([
      'chakka',
      'Chakka (Hung Yogurt)',
      300,
      'g',
      'raw',
      'Raw Greek Yogurt',
      900,
      'g',
      0,
      'Example placeholder — replace with your real ratio',
    ]);
    basesSheet.setFrozenRows(1);
  }

  // 2. Recipes tab
  let recipesSheet = ss.getSheetByName(SHEET_NAMES.RECIPES);
  if (!recipesSheet) {
    recipesSheet = ss.insertSheet(SHEET_NAMES.RECIPES);
    recipesSheet.appendRow([
      'product_key',
      'flavour_key',
      'format_key',
      'yield_qty',
      'yield_unit',
      'ingredient_type',
      'ingredient_key',
      'qty',
      'unit',
      'buffer_pct',
      'notes',
    ]);
    // Placeholder example rows — replace with your real private recipes
    recipesSheet.appendRow(['cannoli', 'mango', '', 6, 'pieces', 'base', 'chakka', 120, 'g', 0, 'Example placeholder']);
    recipesSheet.appendRow(['cannoli', 'mango', '', 6, 'pieces', 'raw', 'Mango Puree', 30, 'g', 0, '']);
    recipesSheet.appendRow(['cannoli', 'mango', '', 6, 'pieces', 'raw', 'Cannoli Shells', 6, 'pcs', 0, '']);
    recipesSheet.setFrozenRows(1);
  }

  // 3. Orders tab
  let ordersSheet = ss.getSheetByName(SHEET_NAMES.ORDERS);
  if (!ordersSheet) {
    ordersSheet = ss.insertSheet(SHEET_NAMES.ORDERS);
    ordersSheet.appendRow([
      'order_id',
      'created_at',
      'customer_name',
      'delivery_date',
      'status',
      'items_json',
      'items_summary',
      'raw_text',
      'notes',
      'reminder_event_id',
    ]);
    ordersSheet.setFrozenRows(1);
    const statusRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(VALID_STATUSES, true)
      .setAllowInvalid(false)
      .build();
    ordersSheet.getRange(2, 5, 500, 1).setDataValidation(statusRule);
  }

  // 4. Settings tab
  let settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  if (!settingsSheet) {
    settingsSheet = ss.insertSheet(SHEET_NAMES.SETTINGS);
    settingsSheet.appendRow(['key', 'value', 'description']);
    settingsSheet.appendRow(['nudge_days_ahead', '4', 'Days before delivery to trigger shopping nudge (covers [today, today+4])']);
    settingsSheet.appendRow(['calendar_id', 'primary', 'Shared Google Calendar ID (or "primary" for default calendar)']);
    settingsSheet.appendRow(['notify_emails', '', 'Comma-separated emails for co-primary morning shopping digest']);
    settingsSheet.appendRow(['default_buffer_pct', '0', 'Default buffer % when recipe/base buffer_pct is blank']);
    settingsSheet.setFrozenRows(1);
  }

  // Generate 256-bit API_TOKEN if not already set
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('API_TOKEN');
  if (!token) {
    token = generateRandomToken_();
    props.setProperty('API_TOKEN', token);
  }

  Logger.log('=== Kitchen Prep Setup Complete ===');
  Logger.log('Your private API_TOKEN (copy into your phone Kitchen Prep settings):');
  Logger.log(token);
  return { ok: true, token };
}

function rotateAccessToken() {
  const props = PropertiesService.getScriptProperties();
  const token = generateRandomToken_();
  props.setProperty('API_TOKEN', token);
  Logger.log('=== API_TOKEN Rotated ===');
  Logger.log('New API_TOKEN (update on both phones):');
  Logger.log(token);
  return { ok: true, token };
}

function sanitizeSheetText_(val) {
  const s = String(val || '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function readSheetObjects_(sheet, tz) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const sheetTz = tz || SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Australia/Melbourne';
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h || '').trim());
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every((cell) => cell === '' || cell === null || cell === undefined)) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      let val = row[c];
      if (headers[c] === 'delivery_date') {
        if (val instanceof Date || (val && typeof val.getTime === 'function')) {
          val = Utilities.formatDate(val, sheetTz, 'yyyy-MM-dd');
        } else {
          val = normalizeDateYmd(val) || String(val || '').trim();
        }
      }
      obj[headers[c]] = val;
    }
    out.push(obj);
  }
  return out;
}

function readSettingsMap_(ss) {
  const rows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.SETTINGS));
  const map = {};
  for (const r of rows) {
    const k = String(r.key || '').trim();
    if (k) map[k] = r.value !== undefined && r.value !== null ? String(r.value).trim() : '';
  }
  return map;
}

function findOrderRowIndexById_(ordersSheet, orderId) {
  const lastRow = ordersSheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = ordersSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim() === String(orderId).trim()) {
      return i + 2; // 1-indexed sheet row
    }
  }
  return -1;
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const expectedToken = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!expectedToken || !constantTimeEqual_(body.token, expectedToken)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized' });
    }

    const action = String(body.action || '').trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'sync') {
      const bases = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.BASES));
      const recipes = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.RECIPES));
      const orders = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.ORDERS));
      const settings = readSettingsMap_(ss);
      return jsonResponse_({ ok: true, bases, recipes, orders, settings });
    }

    if (action === 'saveOrder' || action === 'updateOrderStatus') {
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        const ordersSheet = ss.getSheetByName(SHEET_NAMES.ORDERS);
        if (!ordersSheet) {
          return jsonResponse_({ ok: false, error: 'Orders sheet not found. Run setupTemplateSheets() first.' });
        }

        if (action === 'saveOrder') {
          const customerName = String(body.customerName || '').trim();
          const deliveryDate = normalizeDateYmd(body.deliveryDate);
          if (!customerName) return jsonResponse_({ ok: false, error: 'customerName is required' });
          if (!deliveryDate) return jsonResponse_({ ok: false, error: 'Valid deliveryDate (YYYY-MM-DD) is required' });

          const items = Array.isArray(body.items) ? body.items : [];
          const itemsJson = JSON.stringify(items);
          const itemsSummary = String(body.itemsSummary || '').trim();
          const rawText = String(body.rawText || '').trim();
          const notes = String(body.notes || '').trim();
          const status = VALID_STATUSES.includes(body.status) ? body.status : 'pending';

          if (body.orderId) {
            const rowIdx = findOrderRowIndexById_(ordersSheet, body.orderId);
            if (rowIdx === -1) {
              return jsonResponse_({ ok: false, error: `Order ${body.orderId} not found` });
            }
            const existingRow = ordersSheet.getRange(rowIdx, 1, 1, 10).getValues()[0];
            const existingStatus = VALID_STATUSES.includes(body.status) ? body.status : existingRow[4] || 'pending';
            const updatedRow = [
              existingRow[0],
              existingRow[1],
              sanitizeSheetText_(customerName),
              deliveryDate,
              existingStatus,
              itemsJson,
              sanitizeSheetText_(itemsSummary),
              sanitizeSheetText_(rawText || existingRow[7] || ''),
              sanitizeSheetText_(notes),
              existingRow[9] || '',
            ];
            const range = ordersSheet.getRange(rowIdx, 1, 1, 10);
            range.setNumberFormat('@');
            range.setValues([updatedRow]);
            return jsonResponse_({ ok: true, orderId: String(existingRow[0]), updated: true });
          }

          const nowIso = new Date().toISOString();
          const rand = Utilities.getUuid().slice(0, 6);
          const orderId = `ord_${deliveryDate.replace(/-/g, '')}_${rand}`;
          const newRowIdx = ordersSheet.getLastRow() + 1;
          const newRange = ordersSheet.getRange(newRowIdx, 1, 1, 10);
          newRange.setNumberFormat('@');
          newRange.setValues([
            [
              orderId,
              nowIso,
              sanitizeSheetText_(customerName),
              deliveryDate,
              status,
              itemsJson,
              sanitizeSheetText_(itemsSummary),
              sanitizeSheetText_(rawText),
              sanitizeSheetText_(notes),
              '',
            ],
          ]);
          return jsonResponse_({ ok: true, orderId, created: true });
        }

        if (action === 'updateOrderStatus') {
          const orderId = String(body.orderId || '').trim();
          const status = String(body.status || '').trim().toLowerCase();
          if (!orderId) return jsonResponse_({ ok: false, error: 'orderId is required' });
          if (!VALID_STATUSES.includes(status)) {
            return jsonResponse_({ ok: false, error: `Invalid status "${status}"` });
          }
          const rowIdx = findOrderRowIndexById_(ordersSheet, orderId);
          if (rowIdx === -1) {
            return jsonResponse_({ ok: false, error: `Order ${orderId} not found` });
          }
          ordersSheet.getRange(rowIdx, 5, 1, 1).setValue(status);
          return jsonResponse_({ ok: true, orderId, status });
        }
      } finally {
        lock.releaseLock();
      }
    }

    return jsonResponse_({ ok: false, error: `Unknown action "${action}"` });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function addDaysYmd_(ymd, days) {
  const parts = ymd.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2] + days);
  return normalizeDateYmd(d);
}

function computeOrdersSignature_(orders) {
  const raw = orders
    .map((o) => `${o.order_id}:${o.delivery_date}:${o.items_json || ''}:${o.customer_name || ''}`)
    .sort()
    .join('|');
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
  return Utilities.base64EncodeWebSafe(digest).slice(0, 12);
}

function getTargetCalendar_(calendarId) {
  const id = String(calendarId || '').trim();
  if (!id || id.toLowerCase() === 'primary') {
    return CalendarApp.getDefaultCalendar();
  }
  const cal = CalendarApp.getCalendarById(id);
  if (!cal) {
    throw new Error(
      `Invalid or inaccessible Settings.calendar_id "${id}". Check the Calendar ID and sharing permissions.`
    );
  }
  return cal;
}

function runDailyShoppingNudge() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone() || 'Australia/Melbourne';
  const settings = readSettingsMap_(ss);
  const nudgeDaysAhead = Math.max(0, Number(settings.nudge_days_ahead || 4) || 4);
  const notifyEmails = String(settings.notify_emails || '').trim();

  const bases = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.BASES));
  const recipes = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.RECIPES));
  const ordersSheet = ss.getSheetByName(SHEET_NAMES.ORDERS);
  const allOrders = readSheetObjects_(ordersSheet);

  const now = new Date();
  const todayYmd = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const maxYmd = addDaysYmd_(todayYmd, nudgeDaysAhead);

  // Group pending orders in [today, today + nudge_days_ahead] by delivery_date
  const byDate = new Map();
  for (const ord of allOrders) {
    if (String(ord.status || '').toLowerCase() !== 'pending') continue;
    const d = normalizeDateYmd(ord.delivery_date);
    if (!d) continue;
    if (d >= todayYmd && d <= maxYmd) {
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push(ord);
    }
  }

  const cal = getTargetCalendar_(settings.calendar_id);
  const scanStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, 0, 0, 0);
  const scanEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + nudgeDaysAhead + 14, 23, 59, 59);
  const existingEvents = cal.getEvents(scanStart, scanEnd);

  // Index existing [CW-SHOP:YYYY-MM-DD] events by delivery date
  const eventsByDate = new Map();
  for (const ev of existingEvents) {
    const m = String(ev.getTitle() || '').match(/\[CW-SHOP:(\d{4}-\d{2}-\d{2})\]/);
    if (!m) continue;
    const d = m[1];
    if (!eventsByDate.has(d)) eventsByDate.set(d, []);
    eventsByDate.get(d).push(ev);
  }

  // 1. Delete stale future events whose delivery date now has 0 pending orders
  for (const [d, evList] of eventsByDate.entries()) {
    if (!byDate.has(d)) {
      for (const ev of evList) {
        if (ev.getStartTime() >= now) {
          ev.deleteEvent();
        }
      }
    }
  }

  // 2. Create or update bundled shopping events for active dates
  for (const [deliveryDate, dateOrders] of byDate.entries()) {
    const plan = buildPrepPlan(dateOrders, recipes, bases, settings);
    const sig = computeOrdersSignature_(dateOrders);
    const sigTag = `[CW-SIG:${sig}]`;
    const tag = `[CW-SHOP:${deliveryDate}]`;
    const title = `Shopping: ${deliveryDate} (${dateOrders.length} order${dateOrders.length === 1 ? '' : 's'}) ${tag}`;
    const description = `${formatShoppingListText(plan)}\n\n${sigTag}`;

    const evList = eventsByDate.get(deliveryDate) || [];
    // Sort newest startTime first
    evList.sort((a, b) => b.getStartTime().getTime() - a.getStartTime().getTime());
    const latestEv = evList[0] || null;
    const alreadyMatchesSig = latestEv && String(latestEv.getDescription() || '').includes(sigTag);

    if (alreadyMatchesSig) {
      continue;
    }

    let eventId = '';
    if (latestEv && latestEv.getStartTime() >= now) {
      latestEv.setTitle(title);
      latestEv.setDescription(description);
      eventId = latestEv.getId();
    } else {
      // Either no event yet, or previous event is already in the past and orders changed -> create fresh event today at 11:00-11:30 AM
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 30, 0);
      const created = cal.createEvent(title, start, end, { description });
      created.addPopupReminder(30);
      eventId = created.getId();
    }

    // Record reminder_event_id back onto matching order rows
    if (eventId && ordersSheet) {
      for (const ord of dateOrders) {
        const rowIdx = findOrderRowIndexById_(ordersSheet, ord.order_id);
        if (rowIdx !== -1) {
          ordersSheet.getRange(rowIdx, 10, 1, 1).setValue(eventId);
        }
      }
    }

    // Co-primary email digest
    if (notifyEmails) {
      MailApp.sendEmail({
        to: notifyEmails,
        subject: `The Cannoliwalla — Shopping List for ${deliveryDate} (${dateOrders.length} order${dateOrders.length === 1 ? '' : 's'})`,
        body: formatShoppingListText(plan),
      });
    }
  }
}
