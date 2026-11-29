// Token Radar dashboard — plain DOM, no framework, no network.
// Every number comes from data.js, written beside this directory by main.ts. The valuation is
// recomputed here from the same constants the builder exports, so the detail view shows its own
// arithmetic next to the board's number. No absolute dates are rendered: only durations.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var M = DATA.model;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', watch: false, tab: 'pre', sort: 'implied', dir: -1, selected: null };
  var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
      else node.appendChild(child);
    }
    return node;
  }

  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function finite(x) { return typeof x === 'number' && isFinite(x); }
  function fmtUsd(n) {
    if (!finite(n)) return 'n/a';
    var a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return sign + '$' + Math.round(a / 1e3) + 'K';
    return sign + '$' + Math.round(a);
  }
  function exact(n) {
    if (!finite(n)) return 'n/a';
    return (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function signed(n) { return (n >= 0 ? '+' : '-') + exact(Math.abs(n)); }
  function mult(n) { return finite(n) ? n.toFixed(4) + 'x' : 'n/a'; }
  function pct(n) { return finite(n) ? (n > 0 ? '+' : '') + n.toFixed(2) + '%' : 'n/a'; }
  function age(days) {
    if (!finite(days)) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }

  // Identical arithmetic to lib/model.ts: capped 7d momentum, tiered tenure factor,
  // snapshot-derived comparable multiple, one final rounding and the same cap.
  function factors(row) {
    var change = row.change_7d;
    var growth = finite(change) ? 1 + (clamp(change, M.growth_floor, M.growth_cap) / 100) * M.growth_weight : 1;
    var d = row.age_days;
    var maturity;
    if (!finite(d)) maturity = 1;
    else if (d < M.young_days) maturity = M.young_multiplier;
    else if (d < M.mature_days) maturity = M.mature_multiplier;
    else maturity = M.mature_multiplier + clamp((d - M.mature_days) / (M.full_maturity_days - M.mature_days), 0, 1) * (M.full_multiplier - M.mature_multiplier);
    var s1 = row.tvl_usd * M.base_multiple;
    var s2 = s1 * growth;
    var s3 = s2 * maturity;
    var final = finite(s3) ? clamp(Math.max(1, Math.round(s3)), 1, M.value_cap_usd) : 1;
    return { growth: growth, maturity: maturity, s1: s1, s2: s2, s3: s3, final: final };
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    var q = params.get('q');
    if (q) state.q = q.slice(0, 120);
    var cat = params.get('category');
    if (cat && (cat === 'all' || categories.indexOf(cat) >= 0)) state.category = cat;
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('tab') === 'live') state.tab = 'live';
    var p = params.get('p');
    if (p) state.selected = p;
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.watch) p.set('watch', '1');
    if (state.tab === 'live') p.set('tab', 'live');
    if (state.selected) p.set('p', state.selected);
    var hash = p.toString();
    window.history.replaceState(null, '', hash ? '#' + hash : window.location.pathname);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var source = state.tab === 'live' ? DATA.live : DATA.rows;
    return source.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.tab === 'pre' && state.watch && !r.watchlisted) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortValue(r, key) {
    if (key === 'rank') return state.tab === 'live' ? 0 : r.rank;
    if (key === 'name') return (r.name || '').toLowerCase();
    if (key === 'category') return (r.category || 'Other').toLowerCase();
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'implied') return state.tab === 'live' ? r.mcap_usd : r.implied_value_usd;
    if (key === 'multiple') { var t = r.tvl_usd || 1; return state.tab === 'live' ? r.mcap_usd / t : r.implied_value_usd / t; }
    if (key === 'growth') return finite(r.change_7d) ? r.change_7d : -Infinity;
    if (key === 'age') return state.tab === 'live' ? Infinity : (finite(r.age_days) ? r.age_days : Infinity);
    if (key === 'chains') return (r.chains || []).length;
    return 0;
  }
  function sortedRows() {
    var key = state.sort;
    return visibleRows().sort(function (a, b) {
      var av = sortValue(a, key), bv = sortValue(b, key);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topBar() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Sealed ~2 weeks before judging' }),
        el('span', null, 'DefiLlama protocol index · ', el('b', { text: DATA.model_version })),
        el('span', { text: 'Local data only · no network' })
      )
    );
  }
  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist names, ' + DATA.board_size + ' pre-token rows ranked' }),
        el('p', { text: 'One formula scores every protocol without a traded token: TVL, the comparable market-cap multiple learned from protocols that do trade, capped seven-day TVL momentum and tenure without a token. Live-token protocols are set aside with observed market caps, never treated as forecasts.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('b', { text: String(DATA.watchlist_size) }), el('span', { text: 'Watchlist covered' })),
        el('div', { class: 'fact' }, el('b', { text: String(DATA.board_size) }), el('span', { text: 'Rows scored' })),
        el('div', { class: 'fact' }, el('b', { text: String(DATA.early_size) }), el('span', { text: 'Below the TVL floor' })),
        el('div', { class: 'fact' }, el('b', { text: String(DATA.live_size) }), el('span', { text: 'Live tokens set aside' }))
      )
    );
  }
  function modelCard() {
    var stats = [
      ['Comparables', String(M.comparable_count) + ' token-bearing protocols'],
      ['Median mcap/TVL', mult(M.median_multiple) + ' → base ' + mult(M.base_multiple)],
      ['Regression cross-check', mult(M.regression_multiple) + ' at median TVL ' + fmtUsd(M.comparable_median_tvl_usd)],
      ['Floor / ceiling', mult(M.multiple_floor) + ' / ' + mult(M.multiple_ceiling)],
      ['Value cap', fmtUsd(M.value_cap_usd)]
    ];
    return el('section', { class: 'model-card' },
      el('div', { class: 'model-head' }, el('h2', { text: 'The model' }), el('span', { class: 'tag', text: 'Derived from the snapshot' })),
      el('div', { class: 'formula' },
        'implied = TVL × ', el('em', { text: 'comparable multiple' }), ' × ', el('em', { text: 'momentum' }), ' × ', el('em', { text: 'age factor' }), '  →  whole USD'
      ),
      el('div', { class: 'model-stats' }, stats.map(function (s) {
        return el('span', null, s[0] + ' ', el('b', { text: s[1] }));
      })),
      el('p', { class: 'model-note', text: 'momentum = 1 + clamp(7d, ' + M.growth_floor + ', ' + M.growth_cap + ')/100 × ' + M.growth_weight + ' (unknown → 1). Age factor = ' + M.young_multiplier + ' below ' + M.young_days + 'd, ' + M.mature_multiplier + ' from ' + M.young_days + 'd to ' + M.mature_days + 'd, rising to ' + M.full_multiplier + ' by ' + M.full_maturity_days + 'd, else 1. The median and regression are recomputed at build time from token-bearing rows; a market cap is never used as a forecast.' })
    );
  }
  function controls() {
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () {
      state.q = search.value; writeHash(); render();
      var next = document.getElementById('q');
      if (next) { next.focus(); if (next.setSelectionRange) next.setSelectionRange(next.value.length, next.value.length); }
    });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var watch = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.watch ? 'true' : 'false', onclick: function () { state.watch = !state.watch; writeHash(); render(); } },
      el('span', { class: 'dot' }), 'Watchlist only');
    var pre = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre'; state.selected = null; writeHash(); render(); } });
    var live = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; state.selected = null; writeHash(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'control-label', text: 'Filters' }), el('div', { class: 'chips' }, watch, pre, live)),
      el('span', { class: 'count', text: '' })
    );
  }
  function sortHeader(key, label, num) {
    var active = state.sort === key;
    var th = el('th', { scope: 'col', class: num ? 'num' : '', 'aria-sort': active ? (state.dir < 0 ? 'descending' : 'ascending') : 'none', 'data-active': active ? 'true' : 'false' });
    th.appendChild(el('button', { type: 'button', title: 'Sort by ' + label, onclick: function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; }
      render();
    } }, label, active ? el('span', { class: 'arrow', 'aria-hidden': 'true', text: state.dir < 0 ? '▼' : '▲' }) : null));
    return th;
  }
  function plainHeader(label, num) { return el('th', { scope: 'col', class: num ? 'num' : '', text: label }); }

  function boardTable() {
    var list = sortedRows();
    if (list.length === 0) return el('div', { class: 'panel' }, el('div', { class: 'empty' },
      el('h2', { text: 'No protocol matches those filters' }),
      el('p', { text: 'Clear the search, widen the category or turn off the watchlist filter.' }),
      el('button', { class: 'button', type: 'button', text: 'Reset filters', onclick: function () { state.q = ''; state.category = 'all'; state.watch = false; writeHash(); render(); } })
    ));
    var max = list.reduce(function (a, r) { return Math.max(a, r.implied_value_usd); }, 1);
    var body = el('tbody');
    list.forEach(function (r) {
      var g = r.change_7d;
      body.appendChild(el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num rank', text: String(r.rank) }),
        el('td', null, el('span', { class: 'proto' + (r.watchlisted ? ' watch' : ''), text: r.name }), el('span', { class: 'sub', text: r.slug })),
        el('td', null, el('span', { class: 'sub', style: 'max-width:130px', text: r.category })),
        el('td', { class: 'num cyan', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num amber' }, el('span', { class: 'minibar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round(r.implied_value_usd / max * 100)) + '%' })), fmtUsd(r.implied_value_usd)),
        el('td', { class: 'num', text: mult(r.tvl_usd > 0 ? r.implied_value_usd / r.tvl_usd : 0) }),
        el('td', { class: 'num ' + (!finite(g) ? 'flat' : g >= 0 ? 'pos' : 'neg'), text: pct(g) }),
        el('td', { class: 'num', text: age(r.age_days) }),
        el('td', { class: 'num chains', text: String((r.chains || []).length) })
      ));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { text: 'Pre-token board · click a row for the exact breakdown and costed farm plan. An asterisk marks a watchlist name.' }),
        el('thead', null, el('tr', null,
          sortHeader('rank', '#', true), sortHeader('name', 'Protocol'), sortHeader('category', 'Category'),
          sortHeader('tvl', 'TVL', true), sortHeader('implied', 'Implied value', true), sortHeader('multiple', 'm/I', true),
          sortHeader('growth', '7d', true), sortHeader('age', 'Age', true), plainHeader('Chains', true)
        )), body
      )
    ));
  }
  function liveTable() {
    var list = sortedRows();
    var body = el('tbody');
    list.forEach(function (r) {
      body.appendChild(el('tr', null,
        el('td', { class: 'num dim', text: '—' }),
        el('td', null, el('span', { class: 'proto', text: r.name }), el('span', { class: 'sub', text: r.slug + ' · ' + (r.symbol || '') })),
        el('td', null, el('span', { class: 'sub', text: r.category })),
        el('td', { class: 'num cyan', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num amber', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: mult(r.tvl_usd > 0 ? r.mcap_usd / r.tvl_usd : 0) }),
        el('td', { class: 'num ' + (!finite(r.change_7d) ? 'flat' : r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        el('td', { class: 'num', text: '—' }),
        el('td', { class: 'num chains', text: String((r.chains || []).length) })
      ));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { text: 'Token already trades: market cap is observed, not forecast. These rows are outside the implied-value ranking.' }),
        el('thead', null, el('tr', null,
          plainHeader('Status', true), sortHeader('name', 'Protocol'), sortHeader('category', 'Category'),
          sortHeader('tvl', 'TVL', true), sortHeader('implied', 'Market cap', true), sortHeader('multiple', 'm/TVL', true),
          sortHeader('growth', '7d', true), plainHeader('Age', true), plainHeader('Chains', true)
        )), body
      )
    ));
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });
  function eqLine(label, value, total) {
    return el('div', { class: 'eq-line' + (total ? ' total' : '') }, el('span', { text: label }), el('b', { text: value }));
  }
  function parseStep(s) {
    var m = /^(.*) Cost: (.*)\. Time: (.*)\.$/.exec(s);
    return m ? { action: m[1], cost: m[2], time: m[3] } : { action: s, cost: 'cost not recorded', time: 'time not recorded' };
  }
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var f = factors(row);
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlisted ? ' · watchlist' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('div', { class: 'chips' }, el('span', { class: 'chip cat', text: row.category }), (row.chains || []).map(function (c) { return el('span', { class: 'chip', text: c }); }))
      ),
      el('button', { class: 'close', type: 'button', text: 'Close', 'aria-label': 'Close details', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model breakdown' }),
      el('div', { class: 'equation' },
        eqLine('TVL from snapshot', exact(row.tvl_usd)),
        eqLine('× comparable multiple (median mcap/TVL)', mult(M.base_multiple)),
        eqLine('= after comparable factor', exact(f.s1)),
        eqLine('× momentum = 1 + clamp(' + pct(row.change_7d) + ', ' + M.growth_floor + ', ' + M.growth_cap + ')/100 × ' + M.growth_weight, mult(f.growth)),
        eqLine('= after momentum', exact(f.s2)),
        eqLine('× age factor (' + age(row.age_days) + ' with no token)', mult(f.maturity)),
        eqLine('= before rounding', exact(f.s3)),
        eqLine('Implied value (whole USD, capped)', exact(row.implied_value_usd), true)
      ),
      el('p', { class: 'eq-note', text: 'Contribution in dollars — comparable factor ' + signed(f.s1 - row.tvl_usd) + ', momentum ' + signed(f.s2 - f.s1) + ', age ' + signed(f.s3 - f.s2) + ', rounding and cap ' + signed(f.final - f.s3) + '. Seven-day TVL change ' + pct(row.change_7d) + '; recomputed here ' + exact(f.final) + (f.final === row.implied_value_usd ? ' — matches board.json.' : ' — differs from board.json; data may be stale.') })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan · costed and timed' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var p = parseStep(s);
        return el('li', null, el('b', { text: p.action }), el('span', { class: 'cost' }, el('i', { text: 'Cost: ' }), p.cost, '  ·  ', el('i', { text: 'Time: ' }), p.time));
      })),
      el('p', { class: 'eq-note', text: 'The snapshot records no APR field, so no yield is promised here; rewards must be checked in the protocol’s own interface before depositing.' })
    ));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' }, topBar(), lede(), modelCard(), controls(), state.tab === 'pre' ? boardTable() : liveTable(),
      el('footer', { class: 'foot', text: 'sealed snapshot, ' + (DATA.board_size + DATA.live_size) + ' protocols · ' + DATA.watchlist_size + ' watchlist names · ages are relative to the snapshot' }));
    var count = shell.querySelectorAll('.count')[0];
    var shown = visibleRows().length;
    count.textContent = '';
    count.appendChild(el('b', { text: String(shown) }));
    count.appendChild(document.createTextNode(state.tab === 'pre' ? ' rows shown' : ' live-token rows shown'));
    app.appendChild(shell);
    app.appendChild(dialog);
    app.setAttribute('aria-busy', 'false');
    if (state.selected && state.tab === 'pre') openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
