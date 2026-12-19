/**
 * Quiz lead tracker. Paste this into Google Sheets > Extensions > Apps Script.
 * It keeps two tabs:
 *   Leads  - one row per person, added the moment they fill in their details at the start.
 *            The "Status" column moves along as they go:
 *            Started -> Halfway -> Finished -> Receipt sent (check bank) -> Booked
 *            Anyone stuck on Started or Halfway dropped off: you have their WhatsApp to follow up.
 *            The calendar only opens after they upload a payment receipt. It's saved in your Drive
 *            (folder "Quiz receipts") and linked in the "Receipt" column. Tick "Paid?" once the money is in.
 *   Funnel - every event (open, start, halfway, returned, lead, book_click, receipt, booked)
 * An existing Leads tab from the older version gets the Status column added automatically, nothing is lost.
 *
 * Booked date & time: the website asks this script for the time they picked on Calendly, so it can put it
 * in their WhatsApp message and in the "Booked?" column. One-time setup:
 *   1. Calendly > Integrations & apps > API and webhooks > Personal access tokens > Generate new token
 *   2. Here in Apps Script: Project Settings (gear icon) > Script Properties > Add script property
 *      Property: CALENDLY_TOKEN   Value: the token you just made
 *   3. Choose "testCalendly" next to Run, press Run, and allow access when Google asks
 * Without the token everything still works, the message just won't include the time.
 */

// [column title, field the quiz sends]
const LEAD_FIELDS = [
  ["Time", null], ["Name", "name"], ["WhatsApp", "whatsapp"], ["Email", "email"], ["Status", null], ["Hot lead", "hot"],
  ["Weakest", "weakest"], ["Overall %", "overall"], ["Nutrition %", "nutritionPct"], ["Workout %", "exercisePct"], ["Mindset %", "mindsetPct"],
  ["Goal", "goal"], ["Tried before", "tried"], ["Why now", "why"],
  ["Meals", "meals"], ["Snacks & sweet drinks", "snacks"], ["Water", "water"], ["Workouts", "workout"],
  ["Work schedule", "work"], ["Alcohol / smoke / vape", "habits"], ["Sleep", "sleep"], ["Stress", "stress"],
  ["Urgency", "start"], ["Struggles", "struggles"],
  ["Source", "source"], ["Language", "lang"], ["Booked?", null],
  ["Receipt", null],   // link to the receipt they uploaded (saved in your Google Drive, folder "Quiz receipts")
  ["Paid?", null]      // tick this yourself once you've seen the money in your bank
];
// columns the script fills in separately, or that are yours to fill: never wiped when answers are written
const KEEP_COLS = ["Status", "Booked?", "Receipt", "Paid?"];
const RECEIPT_FOLDER = "Quiz receipts";
const RECEIPT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf" };
const LEAD_COLS = LEAD_FIELDS.map(f => f[0]);
// Columns are found by their header name, not their position. You can add your own columns
// (notes, "Booking cancelled", follow-up dates...) anywhere, or move columns around: nothing breaks
// and the script never starts a new Leads tab. A missing column is simply added back at the end.
let COL = {};                                              // header title -> 1-based column, filled by leadsSheet_
const col_ = title => COL[title];

// status text and its colour in the sheet
const STATUS = {
  started:  ["Started", "#fde2e1"],               // filled in details, then nothing yet
  halfway:  ["Halfway", "#fff1c2"],
  finished: ["Finished", "#e3f0ff"],
  paid:     ["Says paid (check bank)", "#ffe0b2"],   // older page: tapped "I've paid" with no receipt
  receipt:  ["Receipt sent (check bank)", "#ffe0b2"],
  booked:   ["Booked", "#d4f4dd"]
};
const OPEN = [STATUS.started[0], STATUS.halfway[0]];     // still doing the assessment


function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);   // events from one person can arrive a second apart; handle them one at a time
  try {
    const d = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (d.type === "receipt") return saveReceipt_(ss, d);

    const funnel = sheet_(ss, "Funnel", ["Time","Event","Source","Name","WhatsApp"]);
    funnel.appendRow([new Date(), safe_(d.type), safe_(d.source), safe_(d.name), "'" + (d.whatsapp || "")]);

    if (!d.whatsapp) return ok_();   // "open" has no details yet
    const leads = leadsSheet_(ss);

    if (d.type === "start") {
      // same person restarting before finishing: reuse their row, don't add a duplicate
      const r = findRow_(leads, d.whatsapp, true);
      if (r) setStatus_(leads, r, "started");
      else {
        const r = newRow_(leads);
        writeLead_(leads, r, d);
        setStatus_(leads, r, "started");
      }
    }

    if (d.type === "halfway") {
      const r = findRow_(leads, d.whatsapp, true);
      if (r) setStatus_(leads, r, "halfway");
    }

    if (d.type === "lead") {
      // fill in their answers on the row made at the start (or add one, for anyone on the old page)
      let r = findRow_(leads, d.whatsapp, true);
      if (!r) r = newRow_(leads);
      const keep = leads.getRange(r, col_("Time")).getValue();
      writeLead_(leads, r, d);
      if (keep) leads.getRange(r, col_("Time")).setValue(keep);   // keep the time they started
      setStatus_(leads, r, "finished");
    }

    if (d.type === "paid_click") {
      const r = findRow_(leads, d.whatsapp, false);
      if (r && leads.getRange(r, col_("Status")).getValue() !== STATUS.booked[0]) setStatus_(leads, r, "paid");
    }

    if (d.type === "booked") {
      const r = findRow_(leads, d.whatsapp, false);
      if (r) {
        leads.getRange(r, col_("Booked?")).setValue("YES " + (d.slot ? "call " + d.slot : Utilities.formatDate(new Date(), "Asia/Kuala_Lumpur", "dd/MM/yyyy")));
        setStatus_(leads, r, "booked");
      }
    }
    return ok_();
  } finally {
    lock.releaseLock();
  }
}

// the website asks: "what time did they just book?" -> { start: "2026-12-11T12:00:00.000000Z" }
function doGet(e) {
  const uri = String((e && e.parameter && e.parameter.slot) || "");
  const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  // only ever look up a Calendly booking, nothing else
  if (!/^https:\/\/api\.calendly\.com\/scheduled_events\/[A-Za-z0-9-]+$/.test(uri)) return out({});
  const token = PropertiesService.getScriptProperties().getProperty("CALENDLY_TOKEN");
  if (!token) return out({});
  const res = UrlFetchApp.fetch(uri, { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return out({});
  const ev = JSON.parse(res.getContentText()).resource || {};
  return out({ start: ev.start_time || null });
}

// run once after adding CALENDLY_TOKEN: it checks the token works (see the log) and lets Google ask for access
function testCalendly() {
  const token = PropertiesService.getScriptProperties().getProperty("CALENDLY_TOKEN");
  if (!token) { Logger.log("No CALENDLY_TOKEN yet. Add it under Project Settings > Script Properties."); return; }
  const res = UrlFetchApp.fetch("https://api.calendly.com/users/me", { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
  Logger.log(res.getResponseCode() === 200 ? "Calendly connected: " + JSON.parse(res.getContentText()).resource.name
                                           : "Calendly said no (" + res.getResponseCode() + "). Check the token.");
}

function ok_() { return ContentService.createTextOutput("ok"); }

// the payment receipt they upload before the calendar opens: saved to Drive, linked on their Leads row
function saveReceipt_(ss, d) {
  const reply = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  const ext = RECEIPT_TYPES[d.mime];
  const data = String(d.file || "");
  if (!d.whatsapp || !ext || !data || data.length > 11e6) return reply({ ok: false, error: "bad file" });   // ~8 MB max
  const funnel = sheet_(ss, "Funnel", ["Time","Event","Source","Name","WhatsApp"]);
  funnel.appendRow([new Date(), "receipt", safe_(d.source), safe_(d.name), "'" + d.whatsapp]);

  const when = Utilities.formatDate(new Date(), "Asia/Kuala_Lumpur", "yyyy-MM-dd HHmm");
  const fname = [when, String(d.name || "").replace(/[\\/:*?"<>|]/g, "").slice(0, 40), String(d.whatsapp).replace(/\D/g, "")].join(" ") + "." + ext;
  const file = receiptFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), d.mime, fname));

  const leads = leadsSheet_(ss);
  const r = findRow_(leads, d.whatsapp, false);
  if (r) {
    leads.getRange(r, col_("Receipt")).setFormula('=HYPERLINK("' + file.getUrl() + '","View receipt")');
    if (leads.getRange(r, col_("Status")).getValue() !== STATUS.booked[0]) setStatus_(leads, r, "receipt");
  }
  return reply({ ok: true });
}

function receiptFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("RECEIPT_FOLDER_ID");
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) {} }
  const found = DriveApp.getFoldersByName(RECEIPT_FOLDER);
  const folder = found.hasNext() ? found.next() : DriveApp.createFolder(RECEIPT_FOLDER);
  props.setProperty("RECEIPT_FOLDER_ID", folder.getId());
  return folder;
}

function cell_(title, key, d) {
  if (title === "Time") return new Date();
  if (key === null) return "";
  if (key === "whatsapp") return "'" + (d.whatsapp || "");   // keep the leading 0
  if (key === "lang") return d.lang === "ms" ? "BM" : "EN";
  return safe_(d[key]);
}

// most recent row with this WhatsApp number. openOnly: only if they haven't finished yet
function findRow_(leads, wa, openOnly) {
  const want = String(wa).replace(/\D/g, "");
  const last = leads.getLastRow();
  if (!want || last < 2) return 0;
  const wa_ = leads.getRange(2, col_("WhatsApp"), last - 1, 1).getValues();
  const st_ = leads.getRange(2, col_("Status"), last - 1, 1).getValues();
  for (let i = wa_.length - 1; i >= 0; i--) {
    if (String(wa_[i][0]).replace(/\D/g, "") !== want) continue;
    if (openOnly && OPEN.indexOf(st_[i][0]) < 0) return 0;   // their latest row is already finished: a retake gets a new row
    return i + 2;
  }
  return 0;
}

function setStatus_(leads, row, key) {
  leads.getRange(row, col_("Status")).setValue(STATUS[key][0]).setBackground(STATUS[key][1]);
}

// store as plain text: typed answers starting with = + - @ would run as a spreadsheet formula,
// and scores like "8/10" would turn into a date (8 October)
function safe_(v) {
  if (v === undefined || v === null) return "";
  return typeof v === "string" && (/^[=+\-@]/.test(v) || /^\d{1,2}\/\d{1,2}$/.test(v)) ? "'" + v : v;
}

// The Leads tab, always the same one. Reads the header row to learn where each column is.
function leadsSheet_(ss) {
  const sh = sheet_(ss, "Leads", LEAD_COLS);
  readHeader_(sh);
  // very old tab without Status: put it back right after Email and fill it in for existing rows
  if (!COL["Status"] && COL["Email"]) {
    sh.insertColumnAfter(COL["Email"]);
    sh.getRange(1, COL["Email"] + 1).setValue("Status").setFontWeight("bold");
    readHeader_(sh);
    const n = sh.getLastRow() - 1;
    if (n > 0 && COL["Booked?"]) {
      sh.getRange(2, COL["Booked?"], n, 1).getValues()
        .forEach(([b], i) => setStatus_(sh, i + 2, b ? "booked" : "finished"));
    }
  }
  // any other column that's missing (renamed or deleted by hand): add it back at the end
  const missing = LEAD_COLS.filter(t => !COL[t]);
  if (missing.length) {
    const start = Math.max(sh.getLastColumn(), 1) + 1;
    sh.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight("bold");
    readHeader_(sh);
  }
  return sh;
}

function readHeader_(sh) {
  COL = {};
  const n = Math.max(sh.getLastColumn(), 1);
  sh.getRange(1, 1, 1, n).getValues()[0].forEach((t, i) => {
    t = String(t).trim();
    if (t && !COL[t]) COL[t] = i + 1;
  });
}

// next row after the last person. (Not getLastRow(): the empty "Paid?" checkboxes go all the way
// down the sheet and would count as filled rows.)
function newRow_(leads) {
  const last = leads.getLastRow();
  let r = 2;
  if (last >= 2) {
    const wa = leads.getRange(2, col_("WhatsApp"), last - 1, 1).getValues();
    const name = leads.getRange(2, col_("Name"), last - 1, 1).getValues();
    for (let i = wa.length - 1; i >= 0; i--) {
      if (String(wa[i][0]).trim() || String(name[i][0]).trim()) { r = i + 3; break; }
    }
  }
  if (r > leads.getMaxRows()) leads.insertRowsAfter(leads.getMaxRows(), 100);
  leads.getRange(r, col_("Paid?")).insertCheckboxes();
  return r;
}

// write this person's answers into the right columns by name; your own extra columns are left alone
function writeLead_(leads, r, d) {
  LEAD_FIELDS.forEach(([title, key]) => {
    if (KEEP_COLS.indexOf(title) >= 0) return;   // set separately, never wiped
    leads.getRange(r, col_(title)).setValue(cell_(title, key, d));
  });
}

// run this once from the Apps Script editor (select "setup", press Run) to upgrade the sheet right away.
// It also makes the "Quiz receipts" folder in your Drive, so Google asks you to allow Drive access.
function setup() {
  const sh = leadsSheet_(SpreadsheetApp.getActiveSpreadsheet());
  sh.getRange(2, col_("Paid?"), sh.getMaxRows() - 1, 1).insertCheckboxes();
  Logger.log("Receipts folder: " + receiptFolder_().getUrl());
}

function sheet_(ss, name, header) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(header);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, header.length).setFontWeight("bold");
  }
  return sh;
}
