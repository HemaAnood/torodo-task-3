// Run: node import.js   (reads the CSV, cleans it, saves it in bookings.db)
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// ---------- Step 2: read the CSV ----------
function readCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

// ---------- Step 3: clean ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const month = (w) => (w === 'sept' ? 9 : MONTHS.indexOf(w) + 1 || FULL.indexOf(w) + 1);

// Returns '2026-12-19', or null if the date cannot be read.
function readDate(text) {
  const s = text.toLowerCase();
  let m, d, mo, y;
  if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)$/))) [, y, mo, d] = m;
  else if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d\d|\d{4})$/))) [, d, mo, y] = m; // day first
  else if ((m = s.match(/^(\d{1,2})[ -]([a-z]+)(?:[ -](\d\d|\d{4}))?$/))) { [, d, mo, y] = m; mo = month(mo); }
  else if ((m = s.match(/^([a-z]+) (\d{1,2})$/))) { [, mo, d] = m; mo = month(mo); }
  else return null;
  [d, mo] = [Number(d), Number(mo)];
  // No year written: the owner's rule is December = 2026, January = 2027.
  y = y ? Number(y.length === 2 ? '20' + y : y) : mo === 12 ? 2026 : mo === 1 ? 2027 : null;
  if (!y || !mo) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null; // e.g. 31 Nov
  return date.toISOString().slice(0, 10);
}

// Returns { start: 18, end: 19 }, or null.
function readTime(text) {
  const s = text.toLowerCase().replace(/noon/g, 'pm').replace(/\s*(to|-|–|—)\s*/g, '-');
  const parts = s.split('-').map((p) => p.match(/^(\d{1,2})(?::00)?\s*(am|pm)?$/));
  if (parts.length > 2 || parts.includes(null)) return null;
  const [a, b] = parts;
  const to24 = (h, ap) => (ap ? (h >= 1 && h <= 12 ? (h % 12) + (ap === 'pm' ? 12 : 0) : NaN) : h);
  const ap1 = a[2], ap2 = b ? b[2] : undefined;
  let start, end;
  if (!b) { start = to24(+a[1], ap1); end = start + 1; }
  else {
    end = to24(+b[1], ap2 || ap1);
    if (end === 0) end = 24; // 12am as the end means midnight
    start = to24(+a[1], ap1 || ap2);
    if (!ap1 && ap2 && start >= end) start = to24(+a[1], ap2 === 'pm' ? 'am' : 'pm');
  }
  return start < end && end <= 24 && end - start <= 3 ? { start, end } : null;
}

const simple = (s) => s.toLowerCase().replace(/[\s._-]/g, '');
const PLACES = { vn: 'VN', vijaynagar: 'VN', rau: 'RAU', pl: 'PL', palasia: 'PL' };
const COURTS = {
  VN: { C1: ['box1', 'b1', 'c1', 'cricket1', 'cricketbox1'], C2: ['box2', 'b2', 'c2', 'cricket2', 'cricketbox2'] },
  RAU: { C1: ['cricket', 'box', 'c1', 'cricketbox', 'boxcricket'], F1: ['football', 'fb', 'futsal', '5s', '5aside', 'f1'] },
  PL: { F1: ['', 'rooftop', 'terrace', 'football', 'f1', 'fb'] },
};
const readCourt = (place, text) =>
  Object.keys(COURTS[place] || {}).find((c) => COURTS[place][c].includes(simple(text)));

function readPhone(text) {
  let p = text.replace(/[\s-]/g, '');
  if (p.startsWith('+91')) p = p.slice(3);
  else if (p.length === 12 && p.startsWith('91')) p = p.slice(2);
  else if (p.length === 11 && p.startsWith('0')) p = p.slice(1);
  return /^[6-9]\d{9}$/.test(p) ? p : null;
}

// "every Tue & Thu till 28 Jan" gives every such date. Returns null if unreadable.
function readDates(first, notes) {
  if (!/\b(every|weekly)\b/i.test(notes)) return [first];
  const m = notes.toLowerCase().match(/\b(?:every|weekly)\b(.+?)\btill\b(.+)$/);
  if (!m) return null;
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const days = m[1].split(/[\s,&/]+|\band\b/).filter(Boolean)
    .map((w) => names.findIndex((n) => w.length >= 3 && n.startsWith(w)));
  const last = readDate(m[2].trim());
  if (!last || !days.length || days.includes(-1)) return null;
  const dates = [];
  for (const d = new Date(first); d.toISOString().slice(0, 10) <= last; d.setUTCDate(d.getUTCDate() + 1)) {
    if (days.includes(d.getUTCDay())) dates.push(d.toISOString().slice(0, 10));
  }
  return dates.length ? dates : null;
}

const rows = readCsv(readFileSync('data/register-sample.csv', 'utf8'));
console.table(rows.map(({ row_no, venue, date, time, court }) => ({ row_no, venue, date, time, court })));

const clean = [], notSaved = [];
let cleanRows = 0;
// Whoever booked first keeps the slot, so sort by the time the row was typed.
rows.sort((a, b) => a.entered_at.localeCompare(b.entered_at) || a.row_no - b.row_no);

for (const r of rows) {
  const reject = (type, reason) => notSaved.push({ row_no: r.row_no, type, reason });
  if (/\bcancel|\bcxl\b|\bshifted to\b/i.test(r.notes)) { reject('cancelled', 'Booking was cancelled'); continue; }
  const first = readDate(r.date);
  const dates = first && readDates(first, r.notes);
  if (!dates) { reject('unread', `Cannot read date "${r.date}" or repeat note`); continue; }
  const time = readTime(r.time);
  if (!time) { reject('unread', `Cannot read time "${r.time}"`); continue; }
  const place = PLACES[simple(r.venue)];
  const court = readCourt(place, r.court);
  if (!court) { reject('unread', `Unknown place or court "${r.venue}" / "${r.court}"`); continue; }
  const phone = readPhone(r.phone);
  if (!phone) { reject('unread', 'Phone missing or wrong'); continue; }

  let saved = 0;
  for (const date of dates) {
    const other = clean.find((x) => x.place === place && x.court === court && x.date === date
      && x.start < time.end && time.start < x.end);
    if (other) {
      reject(other.phone === phone ? 'duplicate' : 'clash', `${date}: slot already taken by row ${other.row_no}`);
      continue;
    }
    clean.push({ row_no: Number(r.row_no), place, court, date, ...time, customer: r.customer || '(no name)', phone });
    saved++;
  }
  if (saved) cleanRows++;
}

// ---------- Step 4: save in SQLite ----------
const db = new DatabaseSync('bookings.db');
db.exec(`CREATE TABLE IF NOT EXISTS bookings (
  row_no INTEGER, place TEXT, court TEXT, date TEXT, start INTEGER, end INTEGER,
  customer TEXT, phone TEXT,
  UNIQUE (place, court, date, start)
)`);
// Empty the table first, then fill it: running twice never doubles rows.
db.exec('BEGIN; DELETE FROM bookings;');
const add = db.prepare('INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?)');
for (const b of clean) add.run(b.row_no, b.place, b.court, b.date, b.start, b.end, b.customer, b.phone);
db.exec('COMMIT');

notSaved.sort((a, b) => a.row_no - b.row_no);
const csv = notSaved.map((x) => `${x.row_no},${x.type},"${x.reason.replace(/"/g, '""')}"`);
writeFileSync('unread-rows.csv', ['row_no,type,reason', ...csv].join('\n') + '\n');

const count = (type) => new Set(notSaved.filter((x) => x.type === type).map((x) => x.row_no)).size;
console.log(`\nRows in file: ${rows.length}`);
console.log(`Clean rows: ${cleanRows} (saved as ${db.prepare('SELECT COUNT(*) n FROM bookings').get().n} bookings)`);
for (const t of ['unread', 'cancelled', 'duplicate', 'clash']) console.log(`${t}: ${count(t)}`);
