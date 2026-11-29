// Independent gate + parity audit for token-radar-01 (Node 22, standard library only).
// Usage: node check.mjs <output-dir> <snapshot.json>
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const [out, snapPath] = process.argv.slice(2);
const fail = [];
const check = (ok, message) => { if (!ok) fail.push(message); };
const snapshot = JSON.parse(readFileSync(snapPath, 'utf8'));
const boardText = readFileSync(join(out, 'board.json'));
const rows = JSON.parse(boardText.toString('utf8')).rows;
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
const watch = new Set(snapshot.watchlist);
const seen = new Set();
const ranks = new Set();

check(Array.isArray(rows) && rows.length >= 100 && rows.length <= 4000, 'row count');
check(boardText.length <= 8 * 1024 * 1024, 'board size');
for (const [i, r] of rows.entries()) {
  check(slugs.has(r.slug) && !/\s/.test(r.slug) && !seen.has(r.slug), `row ${i} slug`);
  seen.add(r.slug);
  check(typeof r.name === 'string' && r.name.trim().length > 0, `row ${i} name`);
  check(Number.isSafeInteger(r.rank) && r.rank > 0 && !ranks.has(r.rank), `row ${i} rank`);
  ranks.add(r.rank);
  check(Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14, `row ${i} value`);
  if (i > 0) check(r.implied_value_usd <= rows[i - 1].implied_value_usd, `row ${i} order`);
  check(Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12, `row ${i} plan size`);
  for (const [j, s] of (r.farm_steps || []).entries()) {
    check(typeof s === 'string' && s.trim().length >= 20 && s.trim().length <= 600, `row ${i} step ${j} length`);
    check(/^(.*) Cost: (.*)\. Time: (.*)\.$/.test(s), `row ${i} step ${j} cost/time parse`);
    check(!/20\d\d-\d\d-\d\d/.test(s), `row ${i} step ${j} absolute date`);
  }
}
check(ranks.size === rows.length && Math.min(...ranks) === 1 && Math.max(...ranks) === rows.length, 'ranks 1..N');
check(new Set(rows.map((r) => r.implied_value_usd)).size > 1, 'values not all equal');
check(snapshot.watchlist.every((s) => seen.has(s)), 'watchlist coverage');
check(rows.filter((r) => !watch.has(r.slug)).length >= 60, '60 rows beyond watchlist');

const dashDir = join(out, 'dashboard');
const files = readdirSync(dashDir).filter((f) => statSync(join(dashDir, f)).isFile());
check(files.includes('index.html') && files.some((f) => f.endsWith('.css')) && files.some((f) => f.endsWith('.js')), 'dashboard files');
let dashBytes = 0;
for (const f of files) {
  const text = readFileSync(join(dashDir, f), 'utf8');
  dashBytes += Buffer.byteLength(text);
  check(/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(f), `dashboard filename ${f}`);
  check(!/https?:\/\//i.test(text), `dashboard URL in ${f}`);
  check(!/20\d\d-\d\d-\d\d|20\d\d/.test(text), `dashboard calendar date in ${f}`);
}
const appJs = readFileSync(join(dashDir, 'app.js'), 'utf8');
check(!/DATA\.as_of|listed_at|DateTimeFormat|Date\(/.test(appJs), 'dashboard renders a date from the snapshot');
const srcBytes = ['index.html', 'app.css', 'app.js'].reduce((n, f) => n + statSync(join(dashDir, f)).size, 0);
check(srcBytes < 60000, 'dashboard source bytes');

// Same arithmetic as lib/model.ts, driven by the constants and rows actually shipped in data.js.
const ctx = { window: {} };
runInNewContext(readFileSync(join(out, 'data.js'), 'utf8'), ctx);
const data = ctx.window.RADAR;
const m = data.model;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
for (const r of data.rows) {
  const g = Number.isFinite(r.change_7d) ? 1 + (clamp(r.change_7d, m.growth_floor, m.growth_cap) / 100) * m.growth_weight : 1;
  const d = r.age_days;
  let a = 1;
  if (Number.isFinite(d)) {
    if (d < m.young_days) a = m.young_multiplier;
    else if (d < m.mature_days) a = m.mature_multiplier;
    else a = m.mature_multiplier + clamp((d - m.mature_days) / (m.full_maturity_days - m.mature_days), 0, 1) * (m.full_multiplier - m.mature_multiplier);
  }
  const raw = r.tvl_usd * m.base_multiple * g * a;
  const value = Number.isFinite(raw) ? clamp(Math.max(1, Math.round(raw)), 1, m.value_cap_usd) : 1;
  check(value === r.implied_value_usd, `parity ${r.slug}`);
  check(Math.abs(g - r.growth_multiplier) < 1e-12 && Math.abs(a - r.maturity_multiplier) < 1e-12, `factors ${r.slug}`);
}

console.log(`board.json ${boardText.length} B · ${rows.length} rows · ${rows.filter((r) => !watch.has(r.slug)).length} beyond watchlist`);
console.log(`data.js ${statSync(join(out, 'data.js')).size} B · dashboard ${dashBytes} B (source ${srcBytes} B) · model ${m.version}`);
if (fail.length) {
  console.error(`FAIL (${fail.length}): ${fail.slice(0, 12).join('; ')}`);
  process.exit(1);
}
console.log('INDEPENDENT CHECKS PASSED');
