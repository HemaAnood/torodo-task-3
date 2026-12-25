// Run: node server.js   then open http://localhost:3000
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('bookings.db');
const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const hour = (h) => String(h).padStart(2, '0') + ':00';

createServer((req, res) => {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const place = q.get('place') || 'VN';
  const date = q.get('date') || '2026-12-19';
  const list = db.prepare('SELECT * FROM bookings WHERE place = ? AND date = ? ORDER BY start, court').all(place, date);

  const options = ['VN', 'RAU', 'PL']
    .map((p) => `<option ${p === place ? 'selected' : ''}>${p}</option>`).join('');
  const rows = list.map((b) => `<tr><td>${hour(b.start)} to ${hour(b.end)}</td><td>${b.court}</td>
    <td>${safe(b.customer)}</td><td>******${b.phone.slice(-4)}</td></tr>`).join('');

  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Day sheet</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 700px; margin: 2rem auto; padding: 0 1rem; }
  form { display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.5rem; }
  select, input, button { font: inherit; padding: .3rem .6rem; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: .5rem; border-bottom: 1px solid #ccc; }
  th { border-bottom: 2px solid #146c43; }
</style></head><body>
<h1>Day sheet</h1>
<form>
  <label>Place <select name="place">${options}</select></label>
  <label>Date <input type="date" name="date" value="${safe(date)}"></label>
  <button>Show bookings</button>
</form>
<p>${list.length} booking(s) at ${safe(place)} on ${safe(date)}</p>
${list.length ? `<table><tr><th>Time</th><th>Court</th><th>Customer</th><th>Phone</th></tr>${rows}</table>` : '<p>No bookings. Try another date.</p>'}
</body></html>`);
}).listen(3000, () => console.log('Open http://localhost:3000'));
