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
const tile = (k, v, sub = '') => v === null || v === undefined ? '' :
  `<div class="zr-tile"><div class="zr-k">${esc(k)}</div><div class="zr-v">${esc(v)}</div>${sub ? `<div class="zr-s">${esc(sub)}</div>` : ''}</div>`;
const rating = stats.veloRating === null ? null : Math.round(stats.veloRating);
const tiles = [
  tile('vELO rating', rating, stats.veloCategory ? `Category: ${stats.veloCategory}` : ''),
  tile('Race finishes', stats.finishes),
  tile('Wins', stats.wins),
  tile('Podiums', stats.podiums),
  tile('Rider type', pretty(stats.phenotype)),
].filter(Boolean).join('\n      ');

const section = `${START}
  <section class="recent zr">
    <h2 class="recent-title">Zwift racing profile</h2>
    <p class="recent-note">Racing record from ZwiftRacing.app, updated automatically. Last refreshed ${asOf}. <a href="https://zwiftracing.app/riders/${RIDER_ID}" target="_blank" rel="noopener">Full profile</a></p>
    <div class="zr-grid">
      ${tiles}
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
