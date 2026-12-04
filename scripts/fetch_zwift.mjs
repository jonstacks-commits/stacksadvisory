// Fetches the rider's public ZwiftRacing.app data and rewrites the
// "Zwift racing profile" section of cycling/index.html.
// The API key is read from the ZR_API_KEY environment variable only.
// It is never written to any file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const RIDER_ID = '567370';
const KEY = process.env.ZR_API_KEY;
const HTML = 'cycling/index.html';
const JSON_OUT = 'cycling/zwift.json';
const START = '<!-- ZR:START -->';
const END = '<!-- ZR:END -->';

if (!KEY) { console.error('ZR_API_KEY is not set'); process.exit(1); }

const res = await fetch(`https://api.zwiftracing.app/api/public/riders/${RIDER_ID}`, {
  headers: { Authorization: KEY }, // key sent as-is, no Bearer prefix (per API docs)
});
if (!res.ok) {
  console.error(`API returned HTTP ${res.status}; leaving the page unchanged.`);
  process.exit(1);
}
const r = await res.json();
const shape = (o, pre = '') => Object.entries(o || {}).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) ? shape(v, pre + k + '.') : [`${pre}${k}: ${Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v}`]);
console.log('Response shape (keys and types only):\n' + shape(r).join('\n'));

// Only public competitive-record fields. Body metrics, age and power are deliberately excluded.
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const label = (p) => (p && (typeof p.label === 'string' ? p.label : typeof p.name === 'string' ? p.name : typeof p.type === 'string' ? p.type : null)) || null;
const stats = {
  veloRating: num(r?.velo?.race),
  veloCategory: r?.velo?.category?.name ?? null,
  finishes: num(r?.race?.finishes),
  wins: num(r?.race?.wins),
  podiums: num(r?.race?.podiums),
  dnfs: num(r?.race?.dnfs),
  phenotype: label(r?.phenotype),
};
if (stats.veloRating === null && stats.finishes === null) {
  console.error('Response had none of the expected fields; leaving the page unchanged.');
  console.error('Top-level keys:', Object.keys(r || {}).join(', '));
  process.exit(1);
}

let prev = null;
if (existsSync(JSON_OUT)) { try { prev = JSON.parse(readFileSync(JSON_OUT, 'utf8')).stats; } catch {} }
if (prev && JSON.stringify(prev) === JSON.stringify(stats)) { console.log('No change.'); process.exit(0); }

const asOf = new Date().toISOString().slice(0, 10);
writeFileSync(JSON_OUT, JSON.stringify({ asOf, riderId: RIDER_ID, stats }, null, 2) + '\n');

const pretty = (s) => { if (!s) return s; const w = String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase(); const t = w.charAt(0).toUpperCase() + w.slice(1); return t.replace(/^All rounder$/, 'All-rounder'); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rating = stats.veloRating === null ? null : Math.round(stats.veloRating);
const item = (v, k) => v === null || v === undefined ? '' : `<span class="zr-item"><b>${esc(v)}</b> ${esc(k)}</span>`;
const items = [
  rating === null ? '' : `<span class="zr-item"><b>${rating}</b> vELO${stats.veloCategory ? ' &middot; ' + esc(stats.veloCategory) : ''}</span>`,
  item(stats.finishes, 'races'),
  item(stats.wins, 'wins'),
  item(stats.podiums, 'podiums'),
  stats.phenotype ? `<span class="zr-item">${esc(pretty(stats.phenotype))}</span>` : '',
].filter(Boolean).join('\n      ');

const section = `${START}
  <section class="zr-ticker" aria-label="Zwift racing record">
    <div class="zr-ticker-inner">
      <span class="zr-label">Zwift racing &middot; last 90 days</span>
      ${items}
      <span class="zr-asof">Refreshed daily &middot; ${asOf} &middot; <a href="https://zwiftracing.app/riders/${RIDER_ID}" target="_blank" rel="noopener">Profile</a></span>
    </div>
  </section>
  ${END}`;

let html = readFileSync(HTML, 'utf8');
if (html.includes(START)) {
  html = html.replace(new RegExp(`${START}[\\s\\S]*?${END}`), section);
} else {
  const re = /<section class="recent">[\s\S]*?<\/section>/;
  if (!re.test(html)) { console.error('Could not find the section to replace.'); process.exit(1); }
  html = html.replace(re, section);
}
writeFileSync(HTML, html);
console.log('Updated', HTML, 'and', JSON_OUT);
