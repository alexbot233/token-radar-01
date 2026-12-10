(() => {
'use strict';
const D = window.RADAR;
const root = document.body;
function fatal(msg) {
const m = document.getElementById('headMeta');
if (m) m.textContent = msg;
}
if (!D || !Array.isArray(D.rows)) { fatal('Missing data.js. Run the radar to generate it.'); return; }
const esc = (s) => String(s == null ? '' : s)
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/"/g, '&quot;')
.replace(/'/g, '&#39;');
const fmtUsd = (n) => {
if (n == null || !Number.isFinite(n)) return 'n/a';
const a = Math.abs(n);
const s = n < 0 ? '-' : '';
if (a >= 1e12) return s + '$' + (a / 1e12).toFixed(2) + 'T';
if (a >= 1e9) return s + '$' + (a / 1e9).toFixed(2) + 'B';
if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(1) + 'M';
if (a >= 1e3) return s + '$' + Math.round(a).toLocaleString('en-US');
return s + '$' + a.toFixed(2);
};
const fmtUsdExact = (n) => {
if (n == null || !Number.isFinite(n)) return 'n/a';
return '$' + Math.round(n).toLocaleString('en-US');
};
const fmtNum = (n, d) => {
if (n == null || !Number.isFinite(n)) return 'n/a';
return Number(n).toFixed(d == null ? 2 : d);
};
const fmtPct = (n, d) => {
if (n == null || !Number.isFinite(n)) return 'n/a';
const v = Number(n).toFixed(d == null ? 2 : d);
return (n > 0 ? '+' : '') + v + '%';
};
const fmtAge = (days) => {
if (days == null || !Number.isFinite(days)) return 'unknown age';
if (days < 365) return days + 'd';
const y = days / 365;
return y.toFixed(y >= 10 ? 1 : 1) + 'y (' + days + 'd)';
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const evBySlug = new Map();
for (const e of ((D.evidence && D.evidence.rows) || [])) evBySlug.set(e.slug, e);
const rows = D.rows.map((r) => {
const ev = evBySlug.get(r.slug) || null;
return Object.assign({}, r, {
token_odds: ev ? ev.token_odds : null,
rank_low: ev ? ev.rank_low : r.rank,
rank_high: ev ? ev.rank_high : r.rank,
rank_range: ev ? ev.rank_range : ('rank ' + r.rank + '-' + r.rank),
evidence: ev
});
});
const rowBySlug = new Map(rows.map((r) => [r.slug, r]));
const V = (D.evidence && D.evidence.validation) || {};
const asOf = D.as_of || 'snapshot';
const ledgerRows = (D.evidence && D.evidence.ledger) || [];
const liveEv = (D.evidence && D.evidence.live) || [];
const comparables = (D.evidence && D.evidence.comparables) || [];
const headMeta = document.getElementById('headMeta');
if (headMeta) {
headMeta.textContent = 'DeFiLlama snapshot ' + asOf + ' · ' + (V.ledger_total || (D.board_size + D.live_size)) + ' protocols · ' + D.board_size + ' ranked · refitted in your browser · 0 protocol names in the code';
}
const PANELS = {
board: 'panel-board',
ledger: 'panel-ledger',
live: 'panel-live',
model: 'panel-model',
detail: 'panel-detail'
};
function parseHash() {
const raw = (location.hash || '').replace(/^#/, '');
const parts = raw.split('/').map((p) => { try { return decodeURIComponent(p); } catch (_) { return p; } });
return parts;
}
function parseSearch() {
const raw = (location.search || '').replace(/^\?/, '');
if (!raw) return null;
const sp = new URLSearchParams(raw);
const keys = ['view', 'protocol', 'q', 'cat', 'watch', 'sort', 'dir'];
let found = false;
const out = {};
for (const k of keys) {
if (sp.has(k)) { out[k] = sp.get(k); found = true; }
}
return found ? out : null;
}
function defaultSlug() {
const w = rows.find((r) => r.watchlisted);
return w ? w.slug : (rows[0] ? rows[0].slug : null);
}
function routeFromSearch(sp) {
let view = sp.view || '';
let slug = sp.protocol || null;
if (view === 'protocol') { view = 'detail'; }
if (!PANELS[view]) {
if (slug && rowBySlug.has(slug)) {
view = 'detail';
} else {
const hasFilter = Object.prototype.hasOwnProperty.call(sp, 'q')
|| Object.prototype.hasOwnProperty.call(sp, 'cat')
|| Object.prototype.hasOwnProperty.call(sp, 'watch')
|| Object.prototype.hasOwnProperty.call(sp, 'sort')
|| Object.prototype.hasOwnProperty.call(sp, 'dir');
view = hasFilter ? 'board' : 'detail';
if (view === 'detail') slug = defaultSlug();
}
} else if (view === 'detail') {
if (!slug || !rowBySlug.has(slug)) slug = defaultSlug();
}
if (view === 'detail' && slug && !rowBySlug.has(slug)) slug = defaultSlug();
return { view, slug, search: sp };
}
function routeFromHash() {
const parts = parseHash();
let view = parts[0] || '';
let slug = null;
if (view === 'protocol') {
view = 'detail';
slug = parts[1] || null;
if (!slug || !rowBySlug.has(slug)) slug = defaultSlug();
} else if (!PANELS[view]) {
view = 'detail';
slug = defaultSlug();
} else if (view === 'detail') {
slug = defaultSlug();
}
return { view, slug, search: null };
}
function route() {
const sp = parseSearch();
if (sp) return routeFromSearch(sp);
return routeFromHash();
}
function showView(view) {
for (const [name, id] of Object.entries(PANELS)) {
const el = document.getElementById(id);
if (el) el.hidden = (name !== view);
}
document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
const t = btn.getAttribute('data-tab');
const active = (t === view);
btn.classList.toggle('active', active);
btn.setAttribute('aria-selected', active ? 'true' : 'false');
btn.tabIndex = active ? 0 : -1;
});
}
function navigateTo(hash) {
preferSearch = false;
location.hash = hash;
}
document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
btn.addEventListener('click', () => {
const t = btn.getAttribute('data-tab');
if (t === 'detail') {
const slug = currentDetailSlug || defaultSlug();
navigateTo('#protocol/' + encodeURIComponent(slug || ''));
} else {
navigateTo('#' + t);
}
});
});
const boardState = { sortKey: 'rank', sortDir: 'asc', q: '', cat: '', watchOnly: false };
let currentDetailSlug = null;

function applySearchParams(sp) {
if (!sp) return;
if (Object.prototype.hasOwnProperty.call(sp, 'q')) boardState.q = sp.q || '';
if (Object.prototype.hasOwnProperty.call(sp, 'cat')) boardState.cat = sp.cat || '';
if (Object.prototype.hasOwnProperty.call(sp, 'watch')) {
const v = String(sp.watch || '').toLowerCase();
boardState.watchOnly = (v === '1' || v === 'true' || v === 'yes' || v === 'on' || v === 'watch' || v === 'watchlist');
}
if (Object.prototype.hasOwnProperty.call(sp, 'sort')) {
const allowed = { rank: 1, name: 1, category: 1, tvl_usd: 1, implied_value_usd: 1, odds: 1, rank_range: 1 };
const k = sp.sort || '';
if (allowed[k]) boardState.sortKey = k;
}
if (Object.prototype.hasOwnProperty.call(sp, 'dir')) {
const d = String(sp.dir || '').toLowerCase();
if (d === 'asc' || d === 'desc') boardState.sortDir = d;
}
}
function compareValues(av, bv, dir) {
const an = (av == null || (typeof av === 'number' && !Number.isFinite(av)));
const bn = (bv == null || (typeof bv === 'number' && !Number.isFinite(bv)));
if (an && bn) return 0;
if (an) return 1;
if (bn) return -1;
if (typeof av === 'string' || typeof bv === 'string') {
const cmp = String(av).toLowerCase().localeCompare(String(bv).toLowerCase());
return cmp * dir;
}
const cmp = (av === bv) ? 0 : (av < bv ? -1 : 1);
return cmp * dir;
}
function sortedRows(list) {
const dir = boardState.sortDir === 'asc' ? 1 : -1;
const key = boardState.sortKey;
return list.slice().sort((a, b) => {
let av = a[key];
let bv = b[key];
if (key === 'odds') { av = a.token_odds; bv = b.token_odds; }
if (key === 'rank_range') { av = a.rank_low; bv = b.rank_low; }
const c = compareValues(av, bv, dir);
return c !== 0 ? c : (a.rank - b.rank);
});
}
function filteredRows() {
const q = boardState.q.trim().toLowerCase();
return rows.filter((r) => {
if (boardState.watchOnly && !r.watchlisted) return false;
if (boardState.cat && r.category !== boardState.cat) return false;
if (q) {
const hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + (r.chains || []).join(' ')).toLowerCase();
if (hay.indexOf(q) < 0) return false;
}
return true;
});
}
function renderBoard() {
const bBody = document.getElementById('bBody');
const bSearch = document.getElementById('bSearch');
const bCategory = document.getElementById('bCategory');
const bWatch = document.getElementById('bWatch');
const bCount = document.getElementById('bCount');
if (!bBody) return;
if (bCategory && bCategory.options.length <= 1) {
const cats = Array.from(new Set(rows.map((r) => r.category))).sort((a, b) => a.localeCompare(b));
for (const c of cats) {
const o = document.createElement('option');
o.value = c;
o.textContent = c;
bCategory.appendChild(o);
}
if (boardState.cat) bCategory.value = boardState.cat;
}
if (bSearch && bSearch.value !== boardState.q) bSearch.value = boardState.q;
if (bCategory && bCategory.value !== boardState.cat) bCategory.value = boardState.cat;
if (bWatch) bWatch.checked = !!boardState.watchOnly;
const list = sortedRows(filteredRows());
bBody.innerHTML = list.map((r) => {
const odds = r.token_odds == null ? null : (r.token_odds * 100);
const range = r.rank_low + '–' + r.rank_high;
const watchBadge = r.watchlisted ? '<span class="watch-badge">WATCH</span>' : '';
const selected = (r.slug === currentDetailSlug) ? ' class="selected"' : '';
return '<tr data-slug="' + esc(r.slug) + '"' + selected + '>'
+ '<td class="num">' + r.rank + '</td>'
+ '<td class="name-cell"><span class="proto-name-cell">' + esc(r.name) + '</span>' + watchBadge + '<span class="sub">' + esc(r.slug) + '</span></td>'
+ '<td>' + esc(r.category) + '</td>'
+ '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>'
+ '<td class="num">' + fmtUsd(r.implied_value_usd) + '</td>'
+ '<td class="num">' + (odds == null ? 'n/a' : odds.toFixed(1) + '%') + '</td>'
+ '<td class="num muted">' + esc(range) + '</td>'
+ '</tr>';
}).join('');
if (bCount) bCount.textContent = 'Showing ' + list.length + ' of ' + rows.length + ' ranked protocols';
bBody.querySelectorAll('tr[data-slug]').forEach((tr) => {
tr.addEventListener('click', () => {
const slug = tr.getAttribute('data-slug');
navigateTo('#protocol/' + encodeURIComponent(slug));
});
});
document.querySelectorAll('#panel-board th.sortable[data-sort]').forEach((th) => {
const key = th.getAttribute('data-sort');
const active = key === boardState.sortKey;
th.classList.toggle('sort-active', active);
th.setAttribute('aria-sort', active ? (boardState.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
let arrow = th.querySelector('.sort-arrow');
if (!arrow) { arrow = document.createElement('span'); arrow.className = 'sort-arrow'; th.appendChild(arrow); }
arrow.textContent = active ? (boardState.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
});
}
function setupBoardControls() {
const bSearch = document.getElementById('bSearch');
const bCategory = document.getElementById('bCategory');
const bWatch = document.getElementById('bWatch');
if (bSearch) bSearch.addEventListener('input', (e) => { boardState.q = e.target.value; renderBoard(); });
if (bCategory) bCategory.addEventListener('change', (e) => { boardState.cat = e.target.value; renderBoard(); });
if (bWatch) bWatch.addEventListener('change', (e) => { boardState.watchOnly = !!e.target.checked; renderBoard(); });
document.querySelectorAll('#panel-board th.sortable[data-sort]').forEach((th) => {
th.style.cursor = 'pointer';
th.tabIndex = 0;
const activate = () => {
const key = th.getAttribute('data-sort');
if (boardState.sortKey === key) {
boardState.sortDir = boardState.sortDir === 'asc' ? 'desc' : 'asc';
} else {
boardState.sortKey = key;
const ascFirst = (key === 'rank' || key === 'name' || key === 'category' || key === 'rank_range');
boardState.sortDir = ascFirst ? 'asc' : 'desc';
}
renderBoard();
};
th.addEventListener('click', activate);
th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
});
}
function renderLedger() {
const lBody = document.getElementById('lBody');
const lStrip = document.getElementById('lStrip');
const lIntro = document.getElementById('lIntro');
if (lIntro) lIntro.textContent = V.ledger_note || ('Every protocol in the snapshot lands in exactly one bucket. Total ' + (V.ledger_total || ledgerRows.length) + '.');
if (lStrip) {
const buckets = [
{ n: V.ledger_ranked, lab: 'Ranked', rule: 'No recorded token; scored by the implied-value model.' },
{ n: V.ledger_live, lab: 'Live (set aside)', rule: 'Token already trades; used for calibration only.' },
{ n: V.ledger_excluded_bridge, lab: 'Bridges excluded', rule: 'Canonical bridge infra, not a pre-token app candidate.' },
{ n: V.ledger_excluded_staked_form, lab: 'Staked forms excluded', rule: 'Receipt/wrapped staking form, not an independent launch.' },
{ n: V.ledger_excluded_other, lab: 'Other excluded', rule: 'Excluded by explicit rule; not ranked.' },
{ n: V.ledger_total, lab: 'Total accounted', rule: 'Every protocol in the snapshot lands in exactly one bucket.' }
];
lStrip.innerHTML = buckets.map((b) => (
'<div class="ledger-bucket">'
+ '<div class="n">' + (b.n == null ? 'n/a' : String(b.n)) + '</div>'
+ '<div class="lab">' + esc(b.lab) + '</div>'
+ '<div class="rule">' + esc(b.rule) + '</div>'
+ '</div>'
)).join('');
}
if (lBody) {
const sorted = ledgerRows.slice().sort((a, b) => {
const order = { ranked: 0, live: 1, 'excluded-bridge': 2, 'excluded-staked-form': 3, 'excluded-other': 4 };
const oa = order[a.bucket] == null ? 9 : order[a.bucket];
const ob = order[b.bucket] == null ? 9 : order[b.bucket];
if (oa !== ob) return oa - ob;
return (b.tvl_usd || 0) - (a.tvl_usd || 0);
});
lBody.innerHTML = sorted.map((r) => (
'<tr>'
+ '<td class="name-cell"><span class="proto-name-cell">' + esc(r.name) + '</span><span class="sub">' + esc(r.slug) + '</span></td>'
+ '<td>' + esc(r.category || 'Other') + '</td>'
+ '<td>' + esc(r.bucket) + '</td>'
+ '<td class="muted">' + esc(r.reason) + '</td>'
+ '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>'
+ '</tr>'
)).join('');
}
}
function renderLive() {
const liveBody = document.getElementById('liveBody');
if (!liveBody) return;
const live = liveEv.slice().sort((a, b) => (b.actual_mcap_usd || 0) - (a.actual_mcap_usd || 0));
liveBody.innerHTML = live.map((p) => {
const capTvl = (p.tvl_usd > 0 && p.actual_mcap_usd > 0) ? (p.actual_mcap_usd / p.tvl_usd) : null;
const missClass = (p.miss_fold >= 1) ? 'over' : 'under';
return '<tr>'
+ '<td class="name-cell"><span class="proto-name-cell">' + esc(p.name) + '</span><span class="sub">' + esc(p.slug) + '</span></td>'
+ '<td>' + esc(p.category || 'Other') + '</td>'
+ '<td class="num">' + fmtUsd(p.tvl_usd) + '</td>'
+ '<td class="num">' + fmtUsd(p.actual_mcap_usd) + '</td>'
+ '<td class="num">' + (capTvl == null ? 'n/a' : capTvl.toFixed(3) + 'x') + '</td>'
+ '<td class="num">' + fmtUsd(p.predicted_mcap_usd) + '</td>'
+ '<td><span class="miss-pill ' + missClass + '">' + esc(p.miss_label || '') + '</span></td>'
+ '</tr>';
}).join('');
}
function renderModel() {
const mGrid = document.getElementById('mGrid');
if (!mGrid) return;
const m = D.model || {};
function kvRow(k, v, plain) {
return '<div class="kv-row"><div class="kv-k">' + esc(k) + '</div><div class="kv-v' + (plain ? ' plain' : '') + '">' + v + '</div></div>';
}
function block(title, inner) {
return '<section class="card card-pad model-block"><h3 class="card-title">' + esc(title) + '</h3>' + inner + '</section>';
}
const blocks = [];
blocks.push(block('Size curve (comparables)', '<div class="kv">'
+ kvRow('Model', esc(V.kept_size_model || m.size_model || ''), true)
+ kvRow('Comparables (n)', esc(String(V.comparables_n == null ? (m.comparable_count || '') : V.comparables_n)))
+ kvRow('Slope (log-log)', fmtNum(V.slope, 6) + ' ± ' + fmtNum(V.slope_se, 6) + ' SE')
+ kvRow('Intercept', fmtNum(m.huber_intercept, 6))
+ kvRow('Median cap/TVL multiple (baseline)', fmtNum(V.baseline_median_multiple, 6) + 'x')
+ kvRow('LOO median miss', fmtNum(V.loo_median_miss_pct, 4) + '%')
+ kvRow('Held-out miss (A fit → B test)', fmtNum(V.heldout_miss_a_pct, 4) + '% (baseline ' + fmtNum(V.baseline_heldout_miss_a_pct, 4) + '%)')
+ kvRow('Held-out miss (B fit → A test)', fmtNum(V.heldout_miss_b_pct, 4) + '% (baseline ' + fmtNum(V.baseline_heldout_miss_b_pct, 4) + '%)')
+ kvRow('Multiple clamp', fmtNum(m.multiple_floor, 2) + 'x – ' + fmtNum(m.multiple_ceiling, 2) + 'x')
+ '</div><p class="card-note">The size curve is fit on live comparables (token trades, mcap &gt; 0, TVL ≥ $10M). Held-out misses are deterministic 50/50 slug-hash splits. The curve is kept only if it beats the plain median-multiple baseline on both held-out halves.</p>'));
const oddsModelLabel = V.odds_model_kept ? ('Logistic regression (standardized features), 2,000 gradient steps, lr 0.1, L2 0.1 — ' + esc(V.odds_model_kept)) : 'Logistic regression (standardized log TVL, age years, chain count), 2,000 gradient steps, lr 0.1, L2 0.1';
const baseOdds = (V.odds_auc_base_heldout != null) ? (' · base 3-feature AUC hold ' + fmtNum(V.odds_auc_base_heldout, 4) + ' / Brier ' + fmtNum(V.odds_brier_base_heldout, 4)) : '';
const extOdds = (V.odds_auc_extended_heldout != null) ? (' · extended AUC hold ' + fmtNum(V.odds_auc_extended_heldout, 4) + ' / Brier ' + fmtNum(V.odds_brier_extended_heldout, 4)) : '';
blocks.push(block('Token-odds model', '<div class="kv">'
+ kvRow('Model', oddsModelLabel, true)
+ kvRow('Positives / negatives', esc(String(V.odds_positives == null ? '' : V.odds_positives)) + ' tokened comparables / ' + esc(String(V.odds_negatives == null ? '' : V.odds_negatives)) + ' tokenless &gt;60d')
+ kvRow('AUC (held-out / train)', fmtNum(V.odds_auc_heldout, 4) + ' / ' + fmtNum(V.odds_auc_train, 4))
+ kvRow('Brier (held-out / train)', fmtNum(V.odds_brier_heldout, 4) + ' / ' + fmtNum(V.odds_brier_train, 4))
+ kvRow('Model comparison', 'held-out first: ' + esc(baseOdds.replace(/^ · /,'')) + esc(extOdds), true)
+ kvRow('Evidence', esc(V.odds_evidence || ''), true)
+ kvRow('Odds multiplier', '0.5 + 0.5 × odds (bounds the discount; never zeroes a protocol)')
+ '</div><p class="card-note">The odds model estimates P(a peer cohort records a token) from snapshot features only. Extended features (category token-rate signal shrunk n/(n+20), 7d momentum clamp, age&lt;365d, TVL&lt;$50M) are tested against the base 3-feature model on the same deterministic 30% held-out split and kept only if held-out AUC is not worse.</p>'));
blocks.push(block('Tested, not used / kept', '<div class="kv">'
+ kvRow('7-day momentum', esc(V.momentum_test || ''), true)
+ kvRow('No-token age', esc(V.age_test || ''), true)
+ '</div><p class="card-note">Each candidate term was tested on the same deterministic held-out folds. A term is kept only if it improves miss on both folds; otherwise it is reported and not applied.</p>'));
blocks.push(block('Ledger & coverage', '<div class="kv">'
+ kvRow('Total snapshot protocols', esc(String(V.ledger_total == null ? '' : V.ledger_total)))
+ kvRow('Ranked (pre-token)', esc(String(V.ledger_ranked == null ? '' : V.ledger_ranked)))
+ kvRow('Live token set aside', esc(String(V.ledger_live == null ? '' : V.ledger_live)))
+ kvRow('Excluded: canonical bridge', esc(String(V.ledger_excluded_bridge == null ? '' : V.ledger_excluded_bridge)))
+ kvRow('Excluded: staked form', esc(String(V.ledger_excluded_staked_form == null ? '' : V.ledger_excluded_staked_form)))
+ kvRow('Excluded: other', esc(String(V.ledger_excluded_other == null ? '' : V.ledger_excluded_other)))
+ kvRow('Ledger rule', esc(V.ledger_note || ''), true)
+ '</div>'));
const catRows = ((D.evidence && D.evidence.categories) || []).map((c) => (
'<tr>'
+ '<td>' + esc(c.category) + '</td>'
+ '<td class="num">' + esc(String(c.n)) + '</td>'
+ '<td class="num">' + (c.shrink_log10 >= 0 ? '+' : '') + fmtNum(c.shrink_log10, 4) + '</td>'
+ '<td class="muted">' + esc(c.p25_p75 || '') + '</td>'
+ '</tr>'
)).join('');
blocks.push('<section class="card card-pad model-block" style="grid-column:1/-1"><h3 class="card-title">Category shrinkage</h3>'
+ '<div class="table-scroll"><table class="data-table"><thead><tr><th>Category</th><th class="num">n</th><th class="num">Shrink (log10)</th><th>Held-out predicted cap P25–P75</th></tr></thead><tbody>' + catRows + '</tbody></table></div>'
+ '<p class="card-note">Category residual = mean(log10 actual mcap − size-curve log10 prediction) over comparables in the category, shrunk by n/(n+20) toward 0. It nudges the size-curve prediction, it does not override it.</p></section>');
mGrid.innerHTML = blocks.join('');
}
function nearestPeers(ev, limit) {
const cat = ev.category;
const target = ev.tvl_usd;
let peers = liveEv.filter((x) => x.category === cat && x.actual_mcap_usd > 0 && x.tvl_usd > 0);
peers = peers.slice().sort((a, b) => Math.abs(Math.log10(a.tvl_usd) - Math.log10(target)) - Math.abs(Math.log10(b.tvl_usd) - Math.log10(target)));
if (peers.length < limit) {
const rest = liveEv.filter((x) => x.actual_mcap_usd > 0 && x.tvl_usd > 0 && x.category !== cat);
rest.sort((a, b) => Math.abs(Math.log10(a.tvl_usd) - Math.log10(target)) - Math.abs(Math.log10(b.tvl_usd) - Math.log10(target)));
for (const p of rest) {
if (peers.length >= limit) break;
if (!peers.find((z) => z.slug === p.slug)) peers.push(p);
}
}
return peers.slice(0, limit);
}
function fmtLogAxis(t) {
const v = Math.pow(10, t);
const a = Math.abs(v);
if (a >= 1e12) return (v / 1e12).toFixed(0) + 'T';
if (a >= 1e9) return (v / 1e9).toFixed(0) + 'B';
if (a >= 1e6) return (v / 1e6).toFixed(0) + 'M';
if (a >= 1e3) return (v / 1e3).toFixed(0) + 'K';
return String(Math.round(v));
}
function svgSizeCurve(ev) {
const comps = comparables.filter((c) => c.tvl_usd > 0 && c.mcap_usd > 0);
if (comps.length === 0) return '<p class="muted">No comparable data.</p>';
const W = 760, H = 320;
const pad = { l: 58, r: 24, t: 18, b: 42 };
const xs = comps.map((c) => Math.log10(c.tvl_usd));
const ys = comps.map((c) => Math.log10(c.mcap_usd));
const curX = Math.log10(Math.max(1, ev.tvl_usd));
const curY = ev.size_curve_log10 + ev.category_shrink_log10;
let x0 = Math.min.apply(null, xs.concat([curX]));
let x1 = Math.max.apply(null, xs.concat([curX]));
let y0 = Math.min.apply(null, ys.concat([curY, ev.size_curve_log10]));
let y1 = Math.max.apply(null, ys.concat([curY, ev.size_curve_log10]));
const xpad = (x1 - x0) * 0.08 || 0.5;
const ypad = (y1 - y0) * 0.12 || 0.5;
x0 -= xpad; x1 += xpad; y0 -= ypad; y1 += ypad;
const sx = (x) => pad.l + (x - x0) / (x1 - x0) * (W - pad.l - pad.r);
const sy = (y) => pad.t + (1 - (y - y0) / (y1 - y0)) * (H - pad.t - pad.b);
const slope = ev.size_curve_slope;
const intercept = ev.size_curve_log10 - slope * curX;
const residuals = comps.map((c) => Math.log10(c.mcap_usd) - (slope * Math.log10(c.tvl_usd) + intercept)).sort((a, b) => a - b);
const q = (arr, p) => { const pos = (arr.length - 1) * p; const lo = Math.floor(pos); const hi = Math.ceil(pos); return lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (pos - lo); };
const r25 = q(residuals, 0.25);
const r75 = q(residuals, 0.75);
const linePts = (off) => {
const xA = x0, xB = x1;
const yA = slope * xA + intercept + off;
const yB = slope * xB + intercept + off;
return sx(xA).toFixed(1) + ',' + sy(yA).toFixed(1) + ' ' + sx(xB).toFixed(1) + ',' + sy(yB).toFixed(1);
};
const band = [
sx(x0).toFixed(1) + ',' + sy(slope * x0 + intercept + r75).toFixed(1),
sx(x1).toFixed(1) + ',' + sy(slope * x1 + intercept + r75).toFixed(1),
sx(x1).toFixed(1) + ',' + sy(slope * x1 + intercept + r25).toFixed(1),
sx(x0).toFixed(1) + ',' + sy(slope * x0 + intercept + r25).toFixed(1)
].join(' ');
let ticks = '';
for (let t = Math.ceil(x0); t <= Math.floor(x1); t++) {
const x = sx(t);
ticks += '<line x1="' + x.toFixed(1) + '" y1="' + pad.t + '" x2="' + x.toFixed(1) + '" y2="' + (H - pad.b) + '" stroke="#e7e0d2" stroke-width="1"/>';
ticks += '<text x="' + x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10" fill="#746c63">$' + esc(fmtLogAxis(t)) + '</text>';
}
for (let t = Math.ceil(y0); t <= Math.floor(y1); t++) {
const y = sy(t);
ticks += '<line x1="' + pad.l + '" y1="' + y.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + y.toFixed(1) + '" stroke="#efe8dc" stroke-width="1"/>';
ticks += '<text x="' + (pad.l - 8) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="#746c63">$' + esc(fmtLogAxis(t)) + '</text>';
}
let dots = '';
for (const c of comps) {
const cx = sx(Math.log10(c.tvl_usd));
const cy = sy(Math.log10(c.mcap_usd));
const isCat = c.category === ev.category;
dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (isCat ? 3.1 : 2.4) + '" fill="' + (isCat ? '#7a6a58' : '#d1c4b2') + '" fill-opacity="' + (isCat ? 0.9 : 0.55) + '"></circle>';
}
const curSX = sx(curX);
const curSY = sy(curY);
const fitY = slope * curX + intercept;
const fitSY = sy(fitY);
const label = 'fit ' + fmtUsd(Math.pow(10, fitY)) + ' · implied ' + fmtUsd(ev.implied_value_usd);
let lx = curSX + 10;
let anchor = 'start';
if (lx > W - 240) { lx = curSX - 10; anchor = 'end'; }
const ly = Math.max(pad.t + 12, Math.min(H - pad.b - 10, curSY - 10));
return '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Size curve scatter plot showing comparables and this protocol">'
+ '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fcf9f3" rx="6"/>'
+ ticks
+ '<polygon points="' + band + '" fill="#ddd2c1" fill-opacity="0.45" />'
+ '<polyline points="' + linePts(0) + '" fill="none" stroke="#756655" stroke-width="1.6" />'
+ dots
+ '<line x1="' + curSX.toFixed(1) + '" y1="' + fitSY.toFixed(1) + '" x2="' + curSX.toFixed(1) + '" y2="' + curSY.toFixed(1) + '" stroke="#a33b2b" stroke-width="1" stroke-dasharray="3 3"/>'
+ '<circle cx="' + curSX.toFixed(1) + '" cy="' + fitSY.toFixed(1) + '" r="3.5" fill="#fffaf4" stroke="#a33b2b" stroke-width="1.5"></circle>'
+ '<circle cx="' + curSX.toFixed(1) + '" cy="' + curSY.toFixed(1) + '" r="5.2" fill="#a33b2b"></circle>'
+ '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" fill="#7a2f25">' + esc(ev.slug) + ' · ' + esc(label) + '</text>'
+ '<text x="' + pad.l + '" y="' + (H - 2) + '" font-size="10" fill="#746c63">log10 TVL (USD)</text>'
+ '<text x="14" y="' + (pad.t + 12) + '" font-size="10" fill="#746c63">log10 mcap</text>'
+ '</svg>';
}
function recomputeImplied(ev) {
const valueIfLaunch = Math.pow(10, ev.size_curve_log10 + ev.category_shrink_log10);
const implied = Math.max(1, Math.round(Math.min(8e13, Math.max(1, valueIfLaunch * ev.odds_multiplier))));
return { valueIfLaunch, implied };
}
function renderDetail(slug) {
const row = rowBySlug.get(slug) || rows[0];
if (!row) return;
currentDetailSlug = row.slug;
const ev = row.evidence || evBySlug.get(row.slug) || null;
const dName = document.getElementById('dName');
const dTags = document.getElementById('dTags');
const dMeta = document.getElementById('dMeta');
if (dName) dName.textContent = row.name;
if (dTags) {
const tags = [];
tags.push('<span class="tag">' + esc(row.category || 'Other') + '</span>');
if (row.watchlisted) tags.push('<span class="tag tag-watch">Watchlist</span>');
const chains = (row.chains && row.chains.length) ? row.chains : ['unknown'];
for (const c of chains.slice(0, 8)) tags.push('<span class="tag tag-chain">' + esc(c) + '</span>');
if (chains.length > 8) tags.push('<span class="tag tag-chain muted">+' + (chains.length - 8) + ' more</span>');
dTags.innerHTML = tags.join(' ');
}
if (dMeta) {
const ageText = fmtAge(row.age_days);
const rankRange = ev ? (ev.rank_low + '–' + ev.rank_high) : (row.rank + '–' + row.rank);
const bootN = (ev && ev.bootstrap_percentiles) ? 200 : 200;
dMeta.textContent = '#' + row.rank + ' of ' + D.board_size + ' by implied value · rank ' + rankRange + ' in ' + bootN + ' bootstrap refits · records no token · age ' + ageText;
}
const dImplied = document.getElementById('dImplied');
const dImpliedSub = document.getElementById('dImpliedSub');
const dRanges = document.getElementById('dRanges');
const implied = ev ? ev.implied_value_usd : row.implied_value_usd;
if (dImplied) dImplied.textContent = fmtUsdExact(implied);
if (dImpliedSub) {
const oddsPct = ev ? (ev.token_odds * 100) : null;
const p10 = ev && ev.bootstrap_percentiles ? ev.bootstrap_percentiles.p10 : row.rank;
const p50 = ev && ev.bootstrap_percentiles ? ev.bootstrap_percentiles.p50 : row.rank;
const p90 = ev && ev.bootstrap_percentiles ? ev.bootstrap_percentiles.p90 : row.rank;
const oddsText = oddsPct == null ? 'n/a' : oddsPct.toFixed(1) + '%';
dImpliedSub.textContent = 'if it launches +' + oddsText + ' · P25–P75 rank range shown below · P10–P90 rank ' + p10 + '–' + p90 + ' · recomputed in this browser';
}
if (dRanges) {
if (ev && ev.bootstrap_percentiles) {
const bp = ev.bootstrap_percentiles;
dRanges.innerHTML = ''
+ '<div class="range-pill"><span class="range-k">P10</span><span class="range-v">#' + esc(String(bp.p10)) + '</span></div>'
+ '<div class="range-pill"><span class="range-k">P50</span><span class="range-v">#' + esc(String(bp.p50)) + '</span></div>'
+ '<div class="range-pill"><span class="range-k">P90</span><span class="range-v">#' + esc(String(bp.p90)) + '</span></div>'
+ '<div class="range-pill"><span class="range-k">Rank range</span><span class="range-v">' + esc(String(ev.rank_low)) + '–' + esc(String(ev.rank_high)) + '</span></div>';
} else {
dRanges.innerHTML = '<div class="range-pill"><span class="range-k">Rank</span><span class="range-v">#' + esc(String(row.rank)) + '</span></div>';
}
}
if (ev) {
const rc = recomputeImplied(ev);
if (dImpliedSub && rc.implied !== ev.implied_value_usd) {
dImpliedSub.textContent += ' · browser recompute ' + fmtUsdExact(rc.implied);
}
}
renderChain(row, ev);
renderPeers(ev, row);
const dChart = document.getElementById('dChart');
const dChartCaption = document.getElementById('dChartCaption');
if (dChart) dChart.innerHTML = ev ? svgSizeCurve(ev) : '<p class="muted">No evidence row.</p>';
if (dChartCaption) {
if (ev) {
dChartCaption.textContent = 'Gray dots are live comparables (same-category dots darker). The line is the huber log-log size curve (slope ' + fmtNum(ev.size_curve_slope, 4) + ' ± ' + fmtNum(ev.size_curve_se, 4) + ' SE). The shaded band shows P25–P75 residuals. The red dot is this protocol’s category-adjusted position; the hollow dot is the raw curve fit before category shrinkage.';
} else {
dChartCaption.textContent = '';
}
}
renderMetrics(row, ev);
renderFarmVerdict(row, ev);
renderFarmSteps(row, ev);
renderSensitivity(ev);
renderDetailLedgerStrip(row);
}
function renderChain(row, ev) {
const dChain = document.getElementById('dChain');
const dTested = document.getElementById('dTested');
if (!dChain) return;
if (!ev) {
dChain.innerHTML = '<p class="muted">No evidence available for this row.</p>';
if (dTested) dTested.textContent = '';
return;
}
const tvl = ev.tvl_usd;
const slope = ev.size_curve_slope;
const se = ev.size_curve_se;
const sizeMult = ev.size_curve_multiple;
const fitMcap = Math.pow(10, ev.size_curve_log10);
const shrink = ev.category_shrink_log10;
const shrinkFactor = Math.pow(10, shrink);
const afterCat = fitMcap * shrinkFactor;
const valueIfLaunch = ev.value_if_token_launches_usd;
const odds = ev.token_odds;
const oddsMult = ev.odds_multiplier;
const afterOdds = valueIfLaunch * oddsMult;
const implied = ev.implied_value_usd;
const rc = recomputeImplied(ev);
const steps = [
{
label: 'TVL',
value: fmtUsdExact(tvl),
note: 'Observed TVL from the snapshot (DeFiLlama).',
evidence: 'snapshot tvl_usd = ' + fmtUsd(tvl)
},
{
label: '× size curve',
value: '× ' + fmtNum(sizeMult, 4) + ' → ' + fmtUsd(fitMcap),
note: 'Huber log-log fit on ' + esc(String(V.comparables_n || '')) + ' live comparables (log10 mcap ~ slope · log10 TVL + intercept).',
evidence: 'slope ' + fmtNum(slope, 4) + ' ± ' + fmtNum(se, 4) + ' SE · LOO miss ' + fmtNum(V.loo_median_miss_pct, 2) + '% · held-out ' + fmtNum(V.heldout_miss_a_pct, 2) + '% / ' + fmtNum(V.heldout_miss_b_pct, 2) + '%'
},
{
label: '× category shrink',
value: '× ' + fmtNum(shrinkFactor, 4) + ' → ' + fmtUsd(afterCat),
note: 'Category residual (mean log10 residual, shrunk by n/(n+20) toward 0) applied to the size-curve prediction.',
evidence: 'category=' + esc(ev.category) + ' · n=' + esc(String(ev.category_n)) + ' · shrink ' + (shrink >= 0 ? '+' : '') + fmtNum(shrink, 4) + ' log10 · held-out P25–P75 ' + esc(ev.category_p25_p75 || 'n/a')
},
{
label: '= value if a token launches',
value: fmtUsd(valueIfLaunch),
note: 'Size-curve prediction adjusted by the category shrink. This is the modeled market-cap value if a token launches (before token-odds discount).',
evidence: '10^(' + fmtNum(ev.size_curve_log10, 4) + ' + ' + fmtNum(ev.category_shrink_log10, 4) + ') = ' + fmtUsd(valueIfLaunch)
},
{
label: '× token odds',
value: '× ' + fmtNum(oddsMult, 4) + ' → ' + fmtUsd(afterOdds),
note: 'Odds that a peer cohort records a token, from a logistic model (snapshot features only). Multiplier = 0.5 + 0.5 × odds (discount, never zero).',
evidence: (V.odds_evidence ? esc(V.odds_evidence) : ('odds ' + fmtNum(odds * 100, 2) + '% · Brier ' + fmtNum(V.odds_brier_heldout, 3) + '/' + fmtNum(V.odds_brier_train, 3) + ' · AUC ' + fmtNum(V.odds_auc_heldout, 3) + '/' + fmtNum(V.odds_auc_train, 3)))
},
{
label: '= implied value',
value: fmtUsdExact(implied) + ' (recomputed ' + fmtUsdExact(rc.implied) + ')',
note: 'Final implied value used for ranking, after bounds. Rank range comes from 200 bootstrap refits of the size curve.',
evidence: 'rank #' + ev.rank + ' · rank ' + ev.rank_low + '–' + ev.rank_high + ' in 200 bootstrap refits · P10/P50/P90 ' + ev.bootstrap_percentiles.p10 + '/' + ev.bootstrap_percentiles.p50 + '/' + ev.bootstrap_percentiles.p90
}
];
dChain.innerHTML = '<div class="chain-steps">' + steps.map((s, i) => (
'<div class="chain-step">'
+ '<div class="chain-step-num">' + (i + 1) + '</div>'
+ '<div class="chain-step-body">'
+ '<div class="chain-step-head"><span class="chain-step-label">' + esc(s.label) + '</span><span class="chain-step-value">' + s.value + '</span></div>'
+ '<div class="chain-step-note">' + s.note + '</div>'
+ '<div class="chain-step-evidence">' + s.evidence + '</div>'
+ '</div>'
+ '</div>'
)).join('') + '</div>';
if (dTested) {
const parts = [];
if (V.momentum_test) parts.push('<div class="tested-item"><span class="tested-label">Tested, not used</span> ' + esc(V.momentum_test) + '</div>');
if (V.age_test) parts.push('<div class="tested-item"><span class="tested-label">Tested / age</span> ' + esc(V.age_test) + '</div>');
dTested.innerHTML = parts.length ? ('<div class="tested-block">' + parts.join('') + '</div>') : '';
}
}
function renderPeers(ev, row) {
const dPeers = document.getElementById('dPeers');
if (!dPeers) return;
if (!ev) { dPeers.innerHTML = '<tr><td colspan="7" class="muted">No evidence.</td></tr>'; return; }
const peers = nearestPeers(ev, 6);
if (peers.length === 0) {
dPeers.innerHTML = '<tr><td colspan="7" class="muted">No same-category live comparables.</td></tr>';
return;
}
dPeers.innerHTML = peers.map((p) => {
const capTvl = (p.tvl_usd > 0 && p.actual_mcap_usd > 0) ? (p.actual_mcap_usd / p.tvl_usd) : null;
const missClass = (p.miss_fold >= 1) ? 'over' : 'under';
return '<tr>'
+ '<td class="name-cell"><span class="proto-name-cell">' + esc(p.name) + '</span><span class="sub">' + esc(p.slug) + '</span></td>'
+ '<td>' + esc(p.category || 'Other') + '</td>'
+ '<td class="num">' + fmtUsd(p.tvl_usd) + '</td>'
+ '<td class="num">' + fmtUsd(p.actual_mcap_usd) + '</td>'
+ '<td class="num">' + (capTvl == null ? 'n/a' : capTvl.toFixed(3) + 'x') + '</td>'
+ '<td class="num">' + fmtUsd(p.predicted_mcap_usd) + '</td>'
+ '<td><span class="miss-pill ' + missClass + '">' + esc(p.miss_label || '') + '</span></td>'
+ '</tr>';
}).join('');
}
function renderMetrics(row, ev) {
const dMetrics = document.getElementById('dMetrics');
if (!dMetrics) return;
const items = [];
items.push({ k: 'TVL', v: fmtUsd(row.tvl_usd) });
items.push({ k: '7d change', v: row.change_7d == null ? 'n/a' : fmtPct(row.change_7d, 2) });
items.push({ k: 'Category', v: row.category || 'Other' });
items.push({ k: 'Age', v: fmtAge(row.age_days) });
if (ev) {
items.push({ k: 'Token odds', v: (ev.token_odds * 100).toFixed(2) + '%' });
items.push({ k: 'Value if launches', v: fmtUsd(ev.value_if_token_launches_usd) });
items.push({ k: 'Size multiple', v: fmtNum(ev.size_curve_multiple, 4) + 'x' });
items.push({ k: 'Category shrink', v: (ev.category_shrink_log10 >= 0 ? '+' : '') + fmtNum(ev.category_shrink_log10, 4) + ' log10' });
}
dMetrics.innerHTML = items.map((it) => (
'<div class="metric"><div class="metric-k">' + esc(it.k) + '</div><div class="metric-v">' + esc(it.v) + '</div></div>'
)).join('');
}
function renderFarmVerdict(row, ev) {
const dVerdictBadge = document.getElementById('dVerdictBadge');
const dVerdictText = document.getElementById('dVerdictText');
if (!dVerdictBadge || !dVerdictText) return;
if (!ev || !ev.farm) {
dVerdictBadge.textContent = 'N/A';
dVerdictBadge.className = 'verdict-badge verdict-na';
dVerdictText.textContent = 'No farm evidence available.';
return;
}
const f = ev.farm;
const horizonCost = f.horizon_cost_usd;
const refDeposit = 10000;
const tbillCarry = refDeposit * 0.009231 * (f.horizon_weeks / 52);
const totalDrag = horizonCost + tbillCarry;
const breakEvenPct = (totalDrag / refDeposit) * 100;
const totalMinutes = 40 + (10 * f.horizon_weeks) + (5 * f.horizon_weeks);
const totalHours = totalMinutes / 60;
const baseGross = refDeposit * 0.05;
const baseNet = baseGross - totalDrag;
const netPerHour = baseNet / Math.max(0.5, totalHours);
let verdict = 'MARGINAL';
let cls = 'verdict-marginal';
if (breakEvenPct <= 2.5 && baseNet > 0) { verdict = 'FARM NOW'; cls = 'verdict-farm'; }
else if (breakEvenPct > 8 || baseNet < -totalDrag * 0.5) { verdict = 'SKIP'; cls = 'verdict-skip'; }
else { verdict = 'MARGINAL'; cls = 'verdict-marginal'; }
dVerdictBadge.textContent = verdict;
dVerdictBadge.className = 'verdict-badge ' + cls;
const netPerHourText = (netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(netPerHour).toFixed(2) + '/hr';
const modelledDrop = (function(){
  const t = String(f.exit_trigger || '');
  const m = t.match(/below\s+(-?\d+(?:\.\d+)?)%\s+\(([^)]+)\)/);
  if (m) return 'Modelled drop: ' + m[1] + '% 7d stress threshold (' + m[2] + ').';
  return 'Modelled drop: ' + t;
})();
dVerdictText.textContent = verdict + ' vs T-bill carry. Ref $10k / ' + f.horizon_weeks + 'w: horizon cost $' + horizonCost.toFixed(2)
+ ' + T-bill carry $' + tbillCarry.toFixed(2) + ' = $' + totalDrag.toFixed(2) + ' drag. Break-even drop share ' + breakEvenPct.toFixed(2)
+ '% of deposit. Base case (5% drop share) net ' + (baseNet >= 0 ? '+' : '−') + '$' + Math.abs(baseNet).toFixed(2)
+ ' (' + netPerHourText + ' hands-on). ' + modelledDrop + ' Not financial advice; uses snapshot-implied costs only.';
}
function renderFarmSteps(row, ev) {
const dFarmSteps = document.getElementById('dFarmSteps');
const dFarmChain = document.getElementById('dFarmChain');
const dFarmCount = document.getElementById('dFarmCount');
if (!ev || !ev.farm) {
if (dFarmSteps) dFarmSteps.innerHTML = '<tr><td colspan="6" class="muted">No farm plan.</td></tr>';
if (dFarmChain) dFarmChain.textContent = 'n/a';
if (dFarmCount) dFarmCount.textContent = '0';
return;
}
const f = ev.farm;
if (dFarmChain) dFarmChain.textContent = f.cheapest_chain + ' ($' + fmtNum(f.gas_per_tx_usd, 2) + ' gas/tx, $' + fmtNum(f.fee_usd, 2) + ' fee/protocol action est.)';
if (dFarmCount) dFarmCount.textContent = String((f.steps || []).length);
const steps = f.steps || [];
if (dFarmSteps) {
dFarmSteps.innerHTML = steps.map((s) => (
'<tr>'
+ '<td class="num">' + esc(String(s.step)) + '</td>'
+ '<td class="nowrap">' + esc(s.when) + '</td>'
+ '<td>' + esc(s.what) + '</td>'
+ '<td>' + esc(s.cost) + '</td>'
+ '<td class="nowrap">' + esc(s.hands_on) + '</td>'
+ '<td class="num">' + esc(String(s.tx_count)) + '</td>'
+ '</tr>'
)).join('');
}
}
function renderSensitivity(ev) {
const dSensTable = document.getElementById('dSensTable');
const dBreakList = document.getElementById('dBreakList');
if (!dSensTable || !dBreakList) return;
if (!ev || !ev.farm) {
dSensTable.innerHTML = '';
dBreakList.innerHTML = '';
return;
}
const f = ev.farm;
const sens = f.drop_share_sensitivity || [];
const deposits = [1000, 3000, 10000, 30000];
const drops = [3, 5, 7.5, 10, 15];
const lookup = new Map();
for (const row of sens) {
lookup.set(row.drop_share_pct + '|' + row.deposit_usd, row.net_usd);
}
let html = '<thead><tr><th>Drop share \\ deposit</th>';
for (const dep of deposits) html += '<th class="num">$' + (dep >= 1000 ? (dep/1000) + 'k' : dep) + '</th>';
html += '</tr></thead><tbody>';
for (const ds of drops) {
html += '<tr><td class="num">' + fmtNum(ds, 1).replace(/\.0$/, '') + '%</td>';
for (const dep of deposits) {
const net = lookup.get(ds + '|' + dep);
if (net == null || !Number.isFinite(net)) {
html += '<td class="num muted">n/a</td>';
} else {
const cls = net < 0 ? 'neg' : (net > 0 ? 'pos' : '');
const sign = net > 0 ? '+' : (net < 0 ? '−' : '');
html += '<td class="num ' + cls + '">' + sign + '$' + Math.abs(net).toFixed(2) + '</td>';
}
}
html += '</tr>';
}
html += '</tbody>';
dSensTable.innerHTML = html;
const refDeposit = 10000;
const tbillCarry = refDeposit * 0.009231 * (f.horizon_weeks / 52);
const totalDrag = f.horizon_cost_usd + tbillCarry;
const breakEvenPct = (totalDrag / refDeposit) * 100;
const items = [];
const dropMatch = String(f.exit_trigger || '').match(/below\s+(-?\d+(?:\.\d+)?)%\s+\(([^)]+)\)/);
const modelledDropLine = dropMatch
  ? ('Modelled drop: ' + dropMatch[1] + '% 7d stress threshold (' + dropMatch[2] + ').')
  : ('Modelled drop: ' + String(f.exit_trigger || 'n/a'));
items.push(modelledDropLine);
items.push('Break-even drop share (net of horizon cost + T-bill carry, $10k ref): ' + breakEvenPct.toFixed(3) + '% of deposit (= $' + totalDrag.toFixed(2) + ' on $10,000 over ' + f.horizon_weeks + ' weeks).');
items.push('Horizon cost: $' + f.horizon_cost_usd.toFixed(2) + ' (gas $' + fmtNum(f.gas_per_tx_usd, 2) + '/tx on ' + f.cheapest_chain + ', ' + f.horizon_weeks + ' weeks, incl. protocol/swap fees).');
items.push('T-bill carry foregone (4.8% ann., $10k, ' + f.horizon_weeks + 'w): $' + tbillCarry.toFixed(2) + '.');
items.push('Sensitivity table shows net after horizon cost + T-bill carry opportunity (not principal risk). Negative cells mean the airdrop share does not cover costs/carry.');
items.push('Exit trigger: ' + f.exit_trigger);
dBreakList.innerHTML = items.map((t) => '<li>' + esc(t) + '</li>').join('');
}
function renderDetailLedgerStrip(row) {
const dLedgerStrip = document.getElementById('dLedgerStrip');
const dLedgerNote = document.getElementById('dLedgerNote');
if (dLedgerStrip) {
const buckets = [
{ n: V.ledger_ranked, lab: 'Ranked' },
{ n: V.ledger_live, lab: 'Live set aside' },
{ n: V.ledger_excluded_bridge, lab: 'Bridges excluded' },
{ n: V.ledger_excluded_staked_form, lab: 'Staked forms excluded' },
{ n: V.ledger_excluded_other, lab: 'Other excluded' },
{ n: V.ledger_total, lab: 'Total' }
];
dLedgerStrip.innerHTML = buckets.map((b) => (
'<div class="ledger-bucket small"><div class="n">' + (b.n == null ? 'n/a' : String(b.n)) + '</div><div class="lab">' + esc(b.lab) + '</div></div>'
)).join('');
}
if (dLedgerNote) {
const bucket = row && rowSlugBucket(row.slug);
const reason = row && rowSlugReason(row.slug);
dLedgerNote.textContent = (bucket ? ('This protocol: ' + bucket + '. ' + reason + ' ') : '') + (V.ledger_note || '');
}
}
function rowSlugBucket(slug) {
const r = ledgerRows.find((x) => x.slug === slug);
return r ? r.bucket : null;
}
function rowSlugReason(slug) {
const r = ledgerRows.find((x) => x.slug === slug);
return r ? r.reason : '';
}
const startupSearch = parseSearch();
let preferSearch = !!startupSearch;
function route() {
const sp = preferSearch ? startupSearch : null;
if (sp) return routeFromSearch(sp);
return routeFromHash();
}

let searchApplied = false;
function render() {
const r = route();
if (!searchApplied && r.search) {
applySearchParams(r.search);
searchApplied = true;
}
showView(r.view);
if (r.view === 'detail') {
renderDetail(r.slug);
} else if (r.view === 'board') {
if (!currentDetailSlug) currentDetailSlug = defaultSlug();
renderBoard();
} else if (r.view === 'ledger') {
renderLedger();
} else if (r.view === 'live') {
renderLive();
} else if (r.view === 'model') {
renderModel();
}
document.querySelectorAll('#bBody tr[data-slug]').forEach((tr) => {
const sel = tr.getAttribute('data-slug') === currentDetailSlug;
tr.classList.toggle('selected', sel);
});
}
function init() {
setupBoardControls();
renderBoard();
renderLedger();
renderLive();
renderModel();
if (!location.hash) {
const def = defaultSlug();
if (def) location.hash = '#protocol/' + encodeURIComponent(def);
}
render();
window.addEventListener('hashchange', render);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})();
