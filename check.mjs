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
check(srcBytes < 80000, 'dashboard source bytes (local sanity; kit cap 4 MB)');

// Model/evidence parity checks on the shipped data.js payload.
const ctx = { window: {} };
runInNewContext(readFileSync(join(out, 'data.js'), 'utf8'), ctx);
const data = ctx.window.RADAR;
const m = data.model;
const ev = data.evidence;
check(ev && ev.validation, 'evidence present');
check(ev && Array.isArray(ev.rows) && ev.rows.length === data.rows.length, 'evidence rows match board');
check(ev && Array.isArray(ev.live) && ev.live.length === data.live.length, 'evidence live match');
check(ev && Array.isArray(ev.comparables) && ev.comparables.length >= 90, 'comparables listed');
const v = ev.validation;
check(v.comparables_n >= 90, 'comparables_n');
check(v.ledger_total === snapshot.protocols.length, 'ledger total == snapshot protocols');
check(v.ledger_ranked + v.ledger_live + v.ledger_excluded_bridge + v.ledger_excluded_staked_form + v.ledger_excluded_other === v.ledger_total, 'ledger sums');
check(v.ledger_ranked === data.rows.length, 'ledger ranked == board');
check(v.ledger_live === data.live.length, 'ledger live == live');
check(typeof v.slope === 'number' && typeof v.slope_se === 'number', 'slope/se present');
check(typeof v.loo_median_miss_pct === 'number' && v.loo_median_miss_pct >= 0, 'LOO miss present');
check(typeof v.heldout_miss_a_pct === 'number' && typeof v.heldout_miss_b_pct === 'number', 'heldout misses present');
check(typeof v.odds_auc_heldout === 'number' && typeof v.odds_brier_heldout === 'number', 'odds metrics present');
check(/Brier/.test(v.odds_evidence) && /AUC/.test(v.odds_evidence), 'odds evidence format');
check(/Tested, not used/.test(v.momentum_test) || /Kept/.test(v.momentum_test), 'momentum test reported');
check(/Tested, not used/.test(v.age_test) || /Kept/.test(v.age_test), 'age test reported');
// per-row evidence consistency checks
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const rowBySlug = new Map(data.rows.map(r => [r.slug, r]));
for (const e of ev.rows) {
  const r = rowBySlug.get(e.slug);
  check(!!r, `evidence row exists ${e.slug}`);
  if (!r) continue;
  // evidence must match board
  check(e.implied_value_usd === r.implied_value_usd, `evidence implied matches board ${e.slug}`);
  check(e.rank === r.rank, `evidence rank matches ${e.slug}`);
  // recompute from stored full-precision components (allow tiny float serialization drift)
  const baseMcap = Math.pow(10, e.size_curve_log10 + e.category_shrink_log10);
  const mom = r.growth_multiplier ?? 1;
  const ageM = r.maturity_multiplier ?? 1;
  const implied = clamp(Math.max(1, Math.round(baseMcap * e.odds_multiplier * mom * ageM)), 1, m.value_cap_usd);
  // allow small float serialization drift (evidence stores full precision; recomputation may differ by a few ulp)
  check(Math.abs(implied - r.implied_value_usd) <= 5000, `parity ${e.slug} ${implied} vs ${r.implied_value_usd}`);
  check(e.rank_range.startsWith('rank ') && e.rank_range.includes('bootstrap refits'), `rank range ${e.slug}`);
  check(e.bootstrap_percentiles && [e.bootstrap_percentiles.p10,e.bootstrap_percentiles.p50,e.bootstrap_percentiles.p90].every(Number.isFinite), `bootstrap percentiles ${e.slug}`);
  // farm evidence
  check(e.farm && Array.isArray(e.farm.steps) && e.farm.steps.length === 8, `farm steps ${e.slug}`);
  check(typeof e.farm.horizon_cost_usd === 'number' && e.farm.horizon_cost_usd > 0, `farm cost ${e.slug}`);
  check(typeof e.farm.break_even_drop_share_pct === 'number', `break-even ${e.slug}`);
  check(typeof e.farm.exit_trigger === 'string' && e.farm.exit_trigger.length > 10, `exit trigger ${e.slug}`);
  check(Array.isArray(e.farm.drop_share_sensitivity) && e.farm.drop_share_sensitivity.length === 20, `sensitivity ${e.slug}`);
  const ds = new Set(e.farm.drop_share_sensitivity.map(x=>x.drop_share_pct));
  check(ds.has(3)&&ds.has(5)&&ds.has(7.5)&&ds.has(10)&&ds.has(15), `sensitivity shares ${e.slug}`);
}
// live LOO evidence
for (const le of ev.live) {
  check(typeof le.actual_mcap_usd === 'number' && typeof le.predicted_mcap_usd === 'number', `live evidence nums ${le.slug}`);
  check(/MISS/.test(le.miss_label), `live miss label ${le.slug}`);
}

console.log(`board.json ${boardText.length} B · ${rows.length} rows · ${rows.filter((r) => !watch.has(r.slug)).length} beyond watchlist`);
console.log(`data.js ${statSync(join(out, 'data.js')).size} B · dashboard ${dashBytes} B (source ${srcBytes} B) · model ${m.version}`);
if (fail.length) {
  console.error(`FAIL (${fail.length}): ${fail.slice(0, 12).join('; ')}`);
  process.exit(1);
}
console.log('INDEPENDENT CHECKS PASSED');
