/* Superstore Performance Hub — Tableau data app (viz extension).
   One live VDS query on load (order-line grain); every filter, total and
   insight is computed in JS. No network calls, no CDNs, hand-drawn SVG. */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var BANDS = [
    { id: 'none', label: 'None' },
    { id: 'low', label: '1–20%' },
    { id: 'mid', label: '21–40%' },
    { id: 'high', label: '>40%' }
  ];
  var MEASURES = [
    { id: 'sales', label: 'Sales', kind: 'money' },
    { id: 'profit', label: 'Profit', kind: 'money' },
    { id: 'ratio', label: 'Profit Ratio', kind: 'pct' },
    { id: 'orders', label: 'Orders', kind: 'count' },
    { id: 'aov', label: 'AOV', kind: 'money' }
  ];
  var NS = 'http://www.w3.org/2000/svg';

  /* One query on load, grouped at order-line grain: every group key below is an
     order line, so every KPI, filter, total and insight is a client-side rollup.
     A click never sends another query. */
  var LOAD_QUERY = {
    fields: [
      { fieldCaption: 'Order ID' },
      { fieldCaption: 'Order Date' },
      { fieldCaption: 'Region' },
      { fieldCaption: 'Segment' },
      { fieldCaption: 'Category' },
      { fieldCaption: 'Sub-Category' },
      { fieldCaption: 'Product Name' },
      { fieldCaption: 'Customer Name' },
      { fieldCaption: 'Sales', function: 'SUM', fieldAlias: 'Sales' },
      { fieldCaption: 'Profit', function: 'SUM', fieldAlias: 'Profit' },
      { fieldCaption: 'Discount', function: 'AVG', fieldAlias: 'Discount' }
    ]
  };

  var state = {
    rows: [],
    meta: { years: [], latestYear: null, regions: [], segments: [], categories: [] },
    filters: { year: null, region: 'All', category: 'All', segment: 'All' },
    trendMeasure: 'sales',
    dsName: '',
    loadMs: null,
    ready: false
  };

  function el(id) { return document.getElementById(id); }
  function delay(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function debounce(fn, ms) {
    var t = 0;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  /* ---------- formatting ---------- */
  function fmtMoney(v) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    var neg = v < 0, a = Math.abs(v), s;
    if (a >= 1e9) s = '$' + (a / 1e9).toFixed(1) + 'B';
    else if (a >= 1e6) s = '$' + (a / 1e6).toFixed(1) + 'M';
    else if (a >= 1e3) s = '$' + (a / 1e3).toFixed(1) + 'K';
    else s = '$' + (a < 10 ? a.toFixed(2) : Math.round(a));
    return (neg ? '−' : '') + s;
  }
  function fmtFullMoney(v) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    return (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtInt(v) {
    return (v === null || v === undefined || isNaN(v)) ? '—' : Math.round(v).toLocaleString('en-US');
  }
  function fmtPct(v, dp) {
    if (v === null || v === undefined || isNaN(v)) return 'N/A';
    return (v * 100).toFixed(dp === undefined ? 1 : dp) + '%';
  }
  function fmtPctSigned(v, dp) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    var a = Math.abs(v * 100).toFixed(dp === undefined ? 1 : dp);
    return (v >= 0 ? '+' : '−') + a + '%';
  }
  function fmtMeasure(v, kind) {
    if (kind === 'pct') return fmtPct(v);
    if (kind === 'count') return fmtInt(v);
    return fmtMoney(v);
  }
  function fmtByMeasure(v, measureId) {
    var m = null, i;
    for (i = 0; i < MEASURES.length; i++) { if (MEASURES[i].id === measureId) { m = MEASURES[i]; break; } }
    return fmtMeasure(v, m ? m.kind : 'money');
  }
  function fullByMeasure(v, measureId) {
    var m = null, i;
    for (i = 0; i < MEASURES.length; i++) { if (MEASURES[i].id === measureId) { m = MEASURES[i]; break; } }
    if (!m) return fmtFullMoney(v);
    if (m.kind === 'pct') return fmtPct(v, 2);
    if (m.kind === 'count') return fmtInt(v);
    return fmtFullMoney(v);
  }
  function measureById(id) {
    var i;
    for (i = 0; i < MEASURES.length; i++) { if (MEASURES[i].id === id) return MEASURES[i]; }
    return MEASURES[0];
  }
  function trunc(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }
  function pctChange(cur, prev) {
    if (prev === null || prev === undefined || isNaN(prev) || prev === 0) return null;
    if (cur === null || cur === undefined || isNaN(cur)) return null;
    return (cur - prev) / Math.abs(prev);
  }

  /* ---------- parsing ---------- */
  function parseDate(v) {
    if (v instanceof Date) return v;
    if (typeof v === 'number') return new Date(v);
    if (typeof v === 'string') {
      var mch = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (mch) return new Date(Date.UTC(+mch[1], +mch[2] - 1, +mch[3]));
      var d = new Date(v);
      if (!isNaN(d.getTime())) return d;
    }
    return null;
  }
  function pick(raw, keys) {
    var i;
    for (i = 0; i < keys.length; i++) {
      if (raw[keys[i]] !== undefined && raw[keys[i]] !== null) return raw[keys[i]];
    }
    return null;
  }
  function parseRow(raw) {
    var d = parseDate(pick(raw, ['Order Date']));
    if (!d) return null;
    function num(keys) { var n = Number(pick(raw, keys)); return isNaN(n) ? 0 : n; }
    return {
      orderId: String(pick(raw, ['Order ID']) || ''),
      date: d,
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      region: String(pick(raw, ['Region']) || 'Unknown'),
      segment: String(pick(raw, ['Segment']) || 'Unknown'),
      category: String(pick(raw, ['Category']) || 'Unknown'),
      subCategory: String(pick(raw, ['Sub-Category']) || 'Unknown'),
      product: String(pick(raw, ['Product Name']) || 'Unknown'),
      customer: String(pick(raw, ['Customer Name']) || 'Unknown'),
      sales: num(['Sales']),
      profit: num(['Profit']),
      discount: num(['Discount'])
    };
  }
  function bandId(d) {
    if (d <= 0) return 'none';
    if (d <= 0.2) return 'low';
    if (d <= 0.4) return 'mid';
    return 'high';
  }

  /* ---------- svg helpers ---------- */
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    }
    return e;
  }
  function svgTitle(node, text) {
    var t = svgEl('title', {});
    t.textContent = text;
    node.appendChild(t);
  }
  function niceTicks(min, max, count) {
    if (min === max) { max = min + 1; }
    var span = max - min, step0 = span / count;
    var mag = Math.pow(10, Math.floor(Math.log(step0) / Math.LN10));
    var norm = step0 / mag;
    var step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    var start = Math.floor(min / step) * step, out = [], i;
    for (i = 0; ; i++) {
      var v = Math.round((start + i * step) * 1e9) / 1e9;
      if (v > max + step * 0.001) break;
      out.push(v);
    }
    return out;
  }
  function chartWidth(container, fallback) {
    var w = container.clientWidth || 0;
    return w > 40 ? w : (fallback || 560);
  }
  function emptyMsg(container, msg) {
    container.textContent = '';
    var p = document.createElement('p');
    p.className = 'empty-msg';
    p.textContent = msg || 'No data for this selection.';
    container.appendChild(p);
  }

  /* ---------- extension boot & one live query ---------- */
  function extractData(result) {
    return (result && Array.isArray(result.data)) ? result.data : [];
  }
  function getDataSources() {
    var wb = tableau.extensions.workbook;
    if (wb && typeof wb.getAllDataSourcesAsync === 'function') {
      return wb.getAllDataSourcesAsync();
    }
    var wc = tableau.extensions.worksheetContent;
    if (wc && wc.worksheet && typeof wc.worksheet.getDataSourcesAsync === 'function') {
      return wc.worksheet.getDataSourcesAsync();
    }
    return Promise.resolve([]);
  }
  function pickDataSource(list) {
    var ds = null, i;
    for (i = 0; i < (list || []).length; i++) {
      var n = String((list[i] && list[i].name) || '').toLowerCase();
      if (n.indexOf('superstore') !== -1) { ds = list[i]; break; }
    }
    if (!ds && list && list.length) ds = list[0];
    return ds;
  }
  function queryWithRetry(ds) {
    var attempt = 0;
    function tryOnce() {
      attempt++;
      return ds.queryAsync(LOAD_QUERY).catch(function (err) {
        if (attempt >= 3) throw err;
        return delay([500, 1500, 4000][attempt - 1] || 4000).then(tryOnce);
      });
    }
    return tryOnce();
  }
  function errMsg(err) {
    if (!err) return 'Unknown error';
    if (err.message) return String(err.message);
    if (err.errorCode) return String(err.errorCode);
    return String(err);
  }
  function buildMeta() {
    var years = {}, regions = {}, segments = {}, categories = {};
    state.rows.forEach(function (r) {
      years[r.year] = true; regions[r.region] = true;
      segments[r.segment] = true; categories[r.category] = true;
    });
    function keys(o) { return Object.keys(o).sort(); }
    state.meta.years = keys(years).map(Number).sort(function (a, b) { return b - a; });
    state.meta.latestYear = state.meta.years.length ? state.meta.years[0] : null;
    state.meta.regions = keys(regions);
    state.meta.segments = keys(segments);
    state.meta.categories = keys(categories);
    if (state.filters.year === null) {
      state.filters.year = state.meta.latestYear !== null ? String(state.meta.latestYear) : 'All';
    }
  }
  function loadData() {
    var t0 = Date.now();
    return getDataSources().then(function (list) {
      var ds = pickDataSource(list);
      if (!ds) throw new Error('no data source found in the workbook');
      state.dsName = String((ds && ds.name) || '');
      return queryWithRetry(ds);
    }).then(function (result) {
      state.rows = extractData(result).map(parseRow).filter(function (r) { return r !== null; });
      state.loadMs = Date.now() - t0;
      buildMeta();
    });
  }
  function boot() {
    if (!window.tableau || !tableau.extensions) { showError('Extensions API not loaded'); return; }
    showLoading();
    tableau.extensions.initializeAsync().then(function () {
      return loadData();
    }).then(function () {
      state.ready = true;
      hideLoading();
      wireUI();
      renderAll();
    }).catch(function (err) {
      hideLoading();
      showError(errMsg(err));
    });
  }

  /* ---------- client-side aggregation ---------- */
  function metricsOf(rows) {
    var s = 0, p = 0, o = {};
    rows.forEach(function (r) { s += r.sales; p += r.profit; o[r.orderId] = true; });
    var orders = Object.keys(o).length;
    return {
      sales: s, profit: p,
      ratio: s > 0 ? p / s : null,
      orders: orders,
      aov: orders > 0 ? s / orders : null
    };
  }
  function monthlyAgg(rows) {
    var acc = [], i;
    for (i = 0; i < 12; i++) acc.push({ sales: 0, profit: 0, orders: {} });
    rows.forEach(function (r) {
      var a = acc[r.month];
      a.sales += r.sales; a.profit += r.profit; a.orders[r.orderId] = true;
    });
    return acc;
  }
  function seriesFromAgg(acc, measureId) {
    return acc.map(function (a) {
      var orders = Object.keys(a.orders).length;
      if (measureId === 'orders') return orders;
      if (measureId === 'aov') return orders > 0 ? a.sales / orders : null;
      if (measureId === 'ratio') return a.sales > 0 ? a.profit / a.sales : null;
      if (measureId === 'profit') return a.profit;
      return a.sales;
    });
  }
  function groupAgg(rows, keyFn) {
    var map = {};
    rows.forEach(function (r) {
      var k = keyFn(r);
      if (!map[k]) map[k] = { key: k, sales: 0, profit: 0, orders: {} };
      var g = map[k];
      g.sales += r.sales; g.profit += r.profit; g.orders[r.orderId] = true;
    });
    return Object.keys(map).map(function (k) {
      var g = map[k];
      g.orders = Object.keys(g.orders).length;
      g.ratio = g.sales > 0 ? g.profit / g.sales : null;
      return g;
    });
  }
  function compute() {
    var f = state.filters;
    var fy = (f.year === 'All') ? state.meta.latestYear : Number(f.year);
    var py = state.meta.years.indexOf(fy - 1) !== -1 ? fy - 1 : null;
    function sel(yearVal) {
      return state.rows.filter(function (r) {
        if (yearVal !== null && r.year !== yearVal) return false;
        if (f.region !== 'All' && r.region !== f.region) return false;
        if (f.category !== 'All' && r.category !== f.category) return false;
        if (f.segment !== 'All' && r.segment !== f.segment) return false;
        return true;
      });
    }
    var cur = sel(f.year === 'All' ? null : Number(f.year));
    var curY = sel(fy);
    var prevY = py !== null ? sel(py) : [];
    var kpi = metricsOf(cur), kpiY = metricsOf(curY), kpiP = metricsOf(prevY);
    var totalSales = kpi.sales;
    function withShare(list) {
      list.forEach(function (g) { g.share = totalSales > 0 ? g.sales / totalSales : 0; });
      return list;
    }
    var byRegion = withShare(groupAgg(cur, function (r) { return r.region; })
      .sort(function (a, b) { return b.sales - a.sales; }));
    var byCategory = withShare(groupAgg(cur, function (r) { return r.category; })
      .sort(function (a, b) { return b.sales - a.sales; }));
    var bySubcat = groupAgg(cur, function (r) { return r.subCategory; })
      .sort(function (a, b) { return b.profit - a.profit; });
    var bands = BANDS.map(function (b) {
      return { id: b.id, label: b.label, sales: 0, profit: 0, lines: 0 };
    });
    var bandMap = {};
    bands.forEach(function (b) { bandMap[b.id] = b; });
    cur.forEach(function (r) {
      var b = bandMap[bandId(r.discount)];
      b.sales += r.sales; b.profit += r.profit; b.lines++;
    });
    bands.forEach(function (b) {
      b.ratio = b.sales > 0 ? b.profit / b.sales : null;
      b.share = totalSales > 0 ? b.sales / totalSales : 0;
    });
    var cells = {};
    groupAgg(cur, function (r) { return r.region + '|' + r.category; })
      .forEach(function (g) { cells[g.key] = g; });
    var lossProducts = groupAgg(cur, function (r) { return r.product; })
      .filter(function (g) { return g.profit < 0; })
      .sort(function (a, b) { return a.profit - b.profit; })
      .slice(0, 5);
    var topCustomers = groupAgg(cur, function (r) { return r.customer; })
      .sort(function (a, b) { return b.sales - a.sales; })
      .slice(0, 5);
    return {
      cur: cur, curY: curY, prevY: prevY,
      focusYear: fy, priorYear: py,
      kpi: kpi, kpiY: kpiY, kpiP: kpiP,
      mCur: monthlyAgg(curY), mPrev: monthlyAgg(prevY),
      byRegion: byRegion, byCategory: byCategory, bySubcat: bySubcat,
      bands: bands, cells: cells,
      lossProducts: lossProducts, topCustomers: topCustomers
    };
  }

  /* ---------- render orchestration ---------- */
  function renderAll() {
    el('content').classList.remove('hidden');
    var ctx = compute();
    syncSelects();
    var sections = [
      ['headline', function () { renderHeadline(ctx); }],
      ['kpis', function () { renderKpis(ctx); }],
      ['trend-chart', function () { renderTrend(ctx); }],
      ['yoy-chart', function () { renderYoy(ctx); }],
      ['region-bars', function () { renderRegionBars(ctx); }],
      ['category-bars', function () { renderCategoryBars(ctx); }],
      ['band-chart', function () { renderBands(ctx); }],
      ['heat-chart', function () { renderHeat(ctx); }],
      ['subcat-chart', function () { renderSubcat(ctx); }],
      ['loss-list', function () { renderTops(ctx); }],
      ['insights', function () { renderInsights(ctx); }]
    ];
    sections.forEach(function (s) {
      try {
        s[1]();
      } catch (e) {
        var target = el(s[0]);
        if (target) emptyMsg(target, 'Could not render this section: ' + ((e && e.message) || String(e)));
      }
    });
    renderFooter();
  }
  function fillSelect(sel, values) {
    sel.textContent = '';
    var all = document.createElement('option');
    all.value = 'All';
    all.textContent = 'All';
    sel.appendChild(all);
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = String(v);
      o.textContent = String(v);
      sel.appendChild(o);
    });
  }
  function fillSelects() {
    fillSelect(el('f-year'), state.meta.years);
    fillSelect(el('f-region'), state.meta.regions);
    fillSelect(el('f-category'), state.meta.categories);
    fillSelect(el('f-segment'), state.meta.segments);
  }
  function syncSelects() {
    el('f-year').value = state.filters.year;
    el('f-region').value = state.filters.region;
    el('f-category').value = state.filters.category;
    el('f-segment').value = state.filters.segment;
  }
  function wireUI() {
    fillSelects();
    ['year', 'region', 'category', 'segment'].forEach(function (dim) {
      el('f-' + dim).addEventListener('change', function (e) {
        state.filters[dim] = e.target.value;
        renderAll();
      });
    });
    el('reset').addEventListener('click', resetFilters);
    el('retry').addEventListener('click', function () { hideError(); boot(); });
    window.addEventListener('resize', debounce(function () {
      if (state.ready && state.rows.length) renderAll();
    }, 150));
  }
  function resetFilters() {
    state.filters = {
      year: state.meta.latestYear !== null ? String(state.meta.latestYear) : 'All',
      region: 'All', category: 'All', segment: 'All'
    };
    state.trendMeasure = 'sales';
    renderAll();
  }
  function togglePick(dim, value) {
    state.filters[dim] = (state.filters[dim] === value) ? 'All' : value;
    renderAll();
  }
  function renderHeadline(ctx) {
    var f = state.filters, bits = [];
    var scope = (f.year === 'All') ? 'All years · ' + ctx.focusYear + ' focus' : String(ctx.focusYear);
    if (f.region !== 'All') scope += ' · ' + f.region;
    if (f.category !== 'All') scope += ' · ' + f.category;
    if (f.segment !== 'All') scope += ' · ' + f.segment;
    bits.push(scope);
    var sd = pctChange(ctx.kpiY.sales, ctx.kpiP.sales);
    bits.push('sales ' + fmtMoney(ctx.kpi.sales) +
      (sd !== null ? ' (' + (sd >= 0 ? '▲ ' : '▼ ') + fmtPctSigned(sd) + ' vs ' + ctx.priorYear + ')' : ''));
    bits.push('profit ' + fmtMoney(ctx.kpi.profit) + ' (' + fmtPct(ctx.kpi.ratio) + ' ratio)');
    bits.push(fmtInt(ctx.kpi.orders) + ' orders');
    bits.push('AOV ' + fmtMoney(ctx.kpi.aov));
    el('headline').textContent = bits.join(' · ');
  }
  function renderFooter() {
    el('footer').textContent = (state.dsName || 'Superstore Datasource') +
      ' · ' + fmtInt(state.rows.length) + ' order lines loaded' +
      ' · loaded in ' + (state.loadMs === null ? '—' : state.loadMs + ' ms') +
      ' · v' + VERSION;
  }

  /* ---------- KPI cards ---------- */
  function kpiValue(k, id) {
    if (id === 'sales') return k.sales;
    if (id === 'profit') return k.profit;
    if (id === 'ratio') return k.ratio;
    if (id === 'orders') return k.orders;
    return k.aov;
  }
  function renderKpis(ctx) {
    var holder = el('kpis');
    holder.textContent = '';
    MEASURES.forEach(function (d) {
      var val = kpiValue(ctx.kpi, d.id);
      var valY = kpiValue(ctx.kpiY, d.id);
      var valP = kpiValue(ctx.kpiP, d.id);
      var yoy = pctChange(valY, valP);
      var card = document.createElement('div');
      card.className = 'kpi card' + (state.trendMeasure === d.id ? ' active' : '');
      card.addEventListener('click', function () { state.trendMeasure = d.id; renderAll(); });
      card.title = 'Click to show ' + d.label + ' in the monthly trend';
      var lab = document.createElement('div');
      lab.className = 'k-label';
      lab.textContent = d.label;
      var valEl = document.createElement('div');
      valEl.className = 'k-value';
      valEl.textContent = fmtMeasure(val, d.kind);
      valEl.title = d.label + ': ' + fullByMeasure(val, d.id);
      var yoyEl = document.createElement('div');
      yoyEl.className = 'k-yoy' + (yoy === null ? '' : (yoy >= 0 ? ' up' : ' down'));
      yoyEl.textContent = yoy === null ? '— no prior year'
        : (yoy >= 0 ? '▲ ' : '▼ ') + fmtPctSigned(yoy) + ' vs ' + ctx.priorYear;
      var spark = document.createElement('div');
      spark.className = 'k-spark';
      sparkline(spark, seriesFromAgg(ctx.mCur, d.id), seriesFromAgg(ctx.mPrev, d.id), d.id);
      card.appendChild(lab);
      card.appendChild(valEl);
      card.appendChild(yoyEl);
      card.appendChild(spark);
      holder.appendChild(card);
    });
  }
  function sparkline(container, cur, prev, measureId) {
    container.textContent = '';
    var w = chartWidth(container, 170), h = 30;
    var svg = svgEl('svg', { width: w, height: h });
    var all = [], i;
    for (i = 0; i < 12; i++) {
      if (cur[i] !== null && !isNaN(cur[i])) all.push(cur[i]);
      if (prev[i] !== null && !isNaN(prev[i])) all.push(prev[i]);
    }
    var mx = Math.max.apply(null, all.concat([0]));
    var mn = Math.min.apply(null, all.concat([0]));
    if (mx === mn) mx = mn + 1;
    function x(idx) { return 1 + idx * (w - 2) / 11; }
    function y(v) { return h - 2 - (v - mn) / (mx - mn) * (h - 6); }
    function pathFor(series) {
      var d = '', pen = false, j;
      for (j = 0; j < 12; j++) {
        var v = series[j];
        if (v === null || v === undefined || isNaN(v)) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + x(j).toFixed(1) + ' ' + y(v).toFixed(1) + ' ';
        pen = true;
      }
      return d;
    }
    var dPrev = pathFor(prev);
    if (dPrev) {
      var pPrev = svgEl('path', { d: dPrev, fill: 'none', stroke: '#cbd5e1', 'stroke-width': 1.2, 'stroke-dasharray': '3 2' });
      svgTitle(pPrev, 'Previous year by month (grey)');
      svg.appendChild(pPrev);
    }
    var dCur = pathFor(cur);
    if (dCur) {
      var pCur = svgEl('path', { d: dCur, fill: 'none', stroke: '#2563eb', 'stroke-width': 1.7 });
      svgTitle(pCur, measureById(measureId).label + ' by month — blue current year, grey previous year');
      svg.appendChild(pCur);
    }
    container.appendChild(svg);
  }

  /* ---------- monthly trend ---------- */
  function renderTrend(ctx) {
    var m = measureById(state.trendMeasure);
    var sw = el('trend-switch');
    sw.textContent = '';
    MEASURES.forEach(function (mm) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = mm.label;
      if (mm.id === state.trendMeasure) b.className = 'on';
      b.addEventListener('click', function () { state.trendMeasure = mm.id; renderAll(); });
      sw.appendChild(b);
    });
    var series = seriesFromAgg(ctx.mCur, m.id);
    var prev = seriesFromAgg(ctx.mPrev, m.id);
    var peakIdx = -1, peakVal = null, i;
    for (i = 0; i < 12; i++) {
      var v = series[i];
      if (v !== null && !isNaN(v) && (peakVal === null || v > peakVal)) { peakVal = v; peakIdx = i; }
    }
    el('trend-title').textContent = peakIdx >= 0
      ? MONTHS[peakIdx] + ' peaks ' + m.label.toLowerCase() + ' at ' + fmtByMeasure(peakVal, m.id)
      : 'Monthly ' + m.label;
    var c = el('trend-chart');
    if (!ctx.cur.length) { emptyMsg(c); return; }
    lineChart(c, series, prev, m, ctx, peakIdx, peakVal);
  }
  function lineChart(container, cur, prev, m, ctx, peakIdx, peakVal) {
    container.textContent = '';
    var w = chartWidth(container, 560), h = 190;
    var padL = 54, padR = 16, padT = 16, padB = 22;
    var svg = svgEl('svg', { width: w, height: h });
    var vals = [], i;
    for (i = 0; i < 12; i++) {
      if (cur[i] !== null && !isNaN(cur[i])) vals.push(cur[i]);
      if (prev[i] !== null && !isNaN(prev[i])) vals.push(prev[i]);
    }
    var dMin = Math.min.apply(null, vals.concat([0]));
    var dMax = Math.max.apply(null, vals.concat([0]));
    if (dMin === dMax) dMax = dMin + 1;
    var ticks = niceTicks(dMin, dMax, 3);
    var min = Math.min(dMin, ticks[0]);
    var max = Math.max(dMax, ticks[ticks.length - 1]);
    function x(idx) { return padL + idx * (w - padL - padR) / 11; }
    function y(v) { return padT + (max - v) / (max - min) * (h - padT - padB); }
    ticks.forEach(function (t) {
      var yy = y(t);
      svg.appendChild(svgEl('line', { x1: padL, x2: w - padR, y1: yy, y2: yy, class: 'gridline' }));
      var tEl = svgEl('text', { x: padL - 6, y: yy + 3, class: 'tick', 'text-anchor': 'end' });
      tEl.textContent = m.kind === 'pct' ? (Math.round(t * 1000) / 10) + '%' : fmtMeasure(t, m.kind);
      svg.appendChild(tEl);
    });
    if (min < 0 && max > 0) {
      svg.appendChild(svgEl('line', { x1: padL, x2: w - padR, y1: y(0), y2: y(0), class: 'zeroline' }));
    }
    var step = (w - padL - padR) > 430 ? 1 : 2;
    for (i = 0; i < 12; i += step) {
      var xt = svgEl('text', { x: x(i), y: h - 7, class: 'tick', 'text-anchor': 'middle' });
      xt.textContent = MONTHS[i];
      svg.appendChild(xt);
    }
    function pathFor(series) {
      var d = '', pen = false, j;
      for (j = 0; j < 12; j++) {
        var v = series[j];
        if (v === null || v === undefined || isNaN(v)) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + x(j).toFixed(1) + ' ' + y(v).toFixed(1) + ' ';
        pen = true;
      }
      return d;
    }
    var dPrev = pathFor(prev);
    if (dPrev) {
      var pg = svgEl('path', { d: dPrev, fill: 'none', stroke: '#cbd5e1', 'stroke-width': 1.4, 'stroke-dasharray': '4 3' });
      svgTitle(pg, String(ctx.priorYear) + ' (dashed)');
      svg.appendChild(pg);
    }
    var dCur = pathFor(cur);
    if (dCur && dMin >= 0) {
      var first = -1, last = -1;
      for (i = 0; i < 12; i++) { if (cur[i] !== null && !isNaN(cur[i])) { if (first < 0) first = i; last = i; } }
      var area = 'M' + x(first).toFixed(1) + ' ' + (h - padB) + ' ' +
        dCur.replace(/^M/, 'L') + ' L' + x(last).toFixed(1) + ' ' + (h - padB) + ' Z';
      svg.appendChild(svgEl('path', { d: area, fill: '#dbeafe', opacity: 0.55, stroke: 'none' }));
    }
    if (dCur) {
      svg.appendChild(svgEl('path', { d: dCur, fill: 'none', stroke: '#2563eb', 'stroke-width': 2 }));
    }
    for (i = 0; i < 12; i++) {
      var v2 = cur[i];
      if (v2 === null || v2 === undefined || isNaN(v2)) continue;
      var dot = svgEl('circle', { cx: x(i).toFixed(1), cy: y(v2).toFixed(1), r: 2.4, fill: '#2563eb' });
      svgTitle(dot, MONTHS[i] + ' ' + ctx.focusYear + ': ' + fullByMeasure(v2, m.id));
      svg.appendChild(dot);
    }
    if (peakIdx >= 0 && peakVal !== null && !isNaN(peakVal)) {
      var px = Math.min(Math.max(x(peakIdx), padL + 44), w - padR - 56);
      var lab = svgEl('text', { x: px, y: Math.max(y(peakVal) - 9, 10), class: 'bar-label', 'text-anchor': 'middle', 'font-weight': '700' });
      lab.setAttribute('stroke', '#ffffff');
      lab.setAttribute('stroke-width', '3');
      lab.setAttribute('paint-order', 'stroke');
      lab.textContent = MONTHS[peakIdx] + ' ' + fmtByMeasure(peakVal, m.id);
      svg.appendChild(lab);
    }
    container.appendChild(svg);
  }

  /* ---------- YoY by region / category ---------- */
  function renderYoy(ctx) {
    var regionPicked = state.filters.region !== 'All';
    var keyFn = regionPicked
      ? function (r) { return r.category; }
      : function (r) { return r.region; };
    var values = regionPicked ? state.meta.categories : state.meta.regions;
    var curG = groupAgg(ctx.curY, keyFn);
    var prevG = groupAgg(ctx.prevY, keyFn);
    function find(list, k) {
      var i;
      for (i = 0; i < list.length; i++) { if (list[i].key === k) return list[i]; }
      return null;
    }
    var entries = values.map(function (v) {
      var c = find(curG, v), p = find(prevG, v);
      if (!c && !p) return null;
      return {
        label: v,
        sd: pctChange(c ? c.sales : 0, p ? p.sales : 0),
        pd: pctChange(c ? c.profit : 0, p ? p.profit : 0)
      };
    }).filter(Boolean).sort(function (a, b) { return (b.sd || 0) - (a.sd || 0); });
    var legend = el('yoy-legend');
    legend.textContent = '';
    legend.appendChild(legendSwatch('#16a34a', 'Sales YoY'));
    legend.appendChild(legendSwatch('#475569', 'Profit YoY'));
    var best = null, i;
    for (i = 0; i < entries.length; i++) {
      if (entries[i].sd !== null && (best === null || entries[i].sd > best.sd)) best = entries[i];
    }
    el('yoy-title').textContent =
      (best ? best.label + ' leads sales growth at ' + fmtPctSigned(best.sd)
            : 'No prior-year comparison available') +
      (regionPicked ? ' (by Category, Region: ' + state.filters.region + ')' : ' (by Region)');
    var c = el('yoy-chart');
    if (!entries.length) { emptyMsg(c); return; }
    var w = chartWidth(c, 560);
    var rowH = 30, labelW = Math.min(Math.max(Math.round(w * 0.24), 100), 170);
    var areaX = labelW + 8, areaW = Math.max(w - areaX - 96, 60);
    var maxAbs = 0.05;
    entries.forEach(function (e) {
      if (e.sd !== null) maxAbs = Math.max(maxAbs, Math.abs(e.sd));
      if (e.pd !== null) maxAbs = Math.max(maxAbs, Math.abs(e.pd));
    });
    var h = entries.length * rowH + 6;
    var svg = svgEl('svg', { width: w, height: h });
    svg.appendChild(svgEl('line', { x1: areaX, x2: areaX, y1: 2, y2: h - 2, class: 'zeroline' }));
    entries.forEach(function (e, idx) {
      var y0 = idx * rowH + 4;
      var lab = svgEl('text', { x: labelW, y: y0 + 8, class: 'bar-label', 'text-anchor': 'end' });
      lab.textContent = trunc(e.label, 18);
      svg.appendChild(lab);
      var rows = [
        { name: 'Sales', dlt: e.sd, color: '#16a34a', by: y0 },
        { name: 'Profit', dlt: e.pd, color: '#475569', by: y0 + 11 }
      ];
      rows.forEach(function (row) {
        var txt = svgEl('text', { x: areaX + 6, y: row.by + 7, class: 'bar-val' });
        if (row.dlt === null) {
          txt.textContent = '—';
          svg.appendChild(txt);
          return;
        }
        var bw = Math.max(2, Math.abs(row.dlt) / maxAbs * areaW);
        var color = row.dlt < 0 ? '#e8590c' : row.color;
        var rect = svgEl('rect', { x: areaX, y: row.by, width: bw.toFixed(1), height: 8, rx: 2, fill: color });
        svgTitle(rect, e.label + ' ' + row.name + ' YoY: ' + fmtPctSigned(row.dlt));
        svg.appendChild(rect);
        txt.setAttribute('x', (areaX + bw + 5).toFixed(1));
        txt.textContent = fmtPctSigned(row.dlt);
        svg.appendChild(txt);
      });
    });
    c.textContent = '';
    c.appendChild(svg);
  }
  function legendSwatch(color, label) {
    var s = document.createElement('span');
    var sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = color;
    s.appendChild(sw);
    s.appendChild(document.createTextNode(label));
    return s;
  }

  /* ---------- horizontal bars (sales by region / category) ---------- */
  function hbars(container, items, opts) {
    container.textContent = '';
    if (!items.length) { emptyMsg(container); return; }
    var w = chartWidth(container, 560);
    var rowH = 24, labelW = Math.min(Math.max(Math.round(w * 0.26), 90), 160);
    var barX = labelW + 8, barW = Math.max(w - barX - 118, 60);
    var maxAbs = 1e-9;
    items.forEach(function (it) { maxAbs = Math.max(maxAbs, Math.abs(it.value)); });
    var h = items.length * rowH + 4;
    var svg = svgEl('svg', { width: w, height: h });
    items.forEach(function (it, idx) {
      var y = idx * rowH + 2, yc = y + 11;
      var g = svgEl('g', {});
      var lab = svgEl('text', { x: labelW, y: yc + 4, class: 'bar-label', 'text-anchor': 'end' });
      lab.textContent = trunc(it.label, 20);
      svgTitle(lab, it.label);
      g.appendChild(lab);
      var bw = Math.max(1, Math.abs(it.value) / maxAbs * barW);
      var rect = svgEl('rect', { x: barX, y: y + 4, width: bw.toFixed(1), height: 14, rx: 3, fill: it.color });
      if (it.active) {
        rect.setAttribute('stroke', '#15803d');
        rect.setAttribute('stroke-width', '2');
      }
      svgTitle(rect, it.tip);
      g.appendChild(rect);
      var val = svgEl('text', { x: (barX + bw + 5).toFixed(1), y: yc + 4, class: 'bar-val' });
      val.textContent = it.display;
      g.appendChild(val);
      if (opts && opts.onPick) {
        var hit = svgEl('rect', { x: 0, y: y, width: w, height: rowH - 1, fill: 'transparent' });
        hit.style.cursor = 'pointer';
        svgTitle(hit, it.label + ' — click to ' + (it.active ? 'clear' : 'apply') + ' this filter');
        hit.addEventListener('click', function () { opts.onPick(it); });
        g.appendChild(hit);
      }
      svg.appendChild(g);
    });
    container.appendChild(svg);
  }
  function salesBars(ctx, list, titleEl, chartEl, dim) {
    var l = list.length ? list[0] : null;
    el(titleEl).textContent = l
      ? trunc(l.key, 18) + ' leads with ' + fmtPct(l.share, 0) + ' of sales'
      : 'No sales in this selection';
    var c = el(chartEl);
    if (!ctx.cur.length) { emptyMsg(c); return; }
    var items = list.map(function (g) {
      return {
        label: g.key,
        value: g.sales,
        color: '#16a34a',
        display: fmtMoney(g.sales) + ' · ' + fmtPct(g.share, 0),
        tip: g.key + ': sales ' + fmtFullMoney(g.sales) + ' (' + fmtPct(g.share) +
          '), profit ' + fmtFullMoney(g.profit) + ', ratio ' + fmtPct(g.ratio) + ' — click to filter',
        active: state.filters[dim] === g.key,
        key: g.key
      };
    });
    hbars(c, items, { onPick: function (it) { togglePick(dim, it.key); } });
  }
  function renderRegionBars(ctx) {
    salesBars(ctx, ctx.byRegion, 'region-title', 'region-bars', 'region');
  }
  function renderCategoryBars(ctx) {
    salesBars(ctx, ctx.byCategory, 'category-title', 'category-bars', 'category');
  }

  /* ---------- profit ratio by discount band ---------- */
  function renderBands(ctx) {
    var bs = ctx.bands;
    var hi = bs[3], none = bs[0];
    el('band-title').textContent =
      (hi.ratio !== null && hi.ratio < 0)
        ? 'Discounts above 40% lose money (' + fmtPct(hi.ratio) + ')'
        : (none.ratio !== null
          ? 'No-discount lines run at ' + fmtPct(none.ratio) + ' margin'
          : 'Profit ratio by discount band');
    var c = el('band-chart');
    if (!ctx.cur.length) { emptyMsg(c); return; }
    var w = chartWidth(c, 560);
    var rowH = 34, labelW = 78;
    var areaX = labelW + 8, areaW = Math.max(w - areaX - 132, 80);
    var maxPos = 0.02, maxNeg = 0;
    bs.forEach(function (b) {
      if (b.ratio === null) return;
      if (b.ratio >= 0) maxPos = Math.max(maxPos, b.ratio);
      else maxNeg = Math.max(maxNeg, -b.ratio);
    });
    var span = maxPos + maxNeg;
    var zeroX = areaX + areaW * (span > 0 ? maxNeg / span : 0);
    var h = bs.length * rowH + 4;
    var svg = svgEl('svg', { width: w, height: h });
    svg.appendChild(svgEl('line', { x1: zeroX, x2: zeroX, y1: 2, y2: h - 2, class: 'zeroline' }));
    bs.forEach(function (b, idx) {
      var y = idx * rowH + 3, yc = y + 12;
      var lab = svgEl('text', { x: labelW, y: yc + 4, class: 'bar-label', 'text-anchor': 'end' });
      lab.textContent = b.label;
      svg.appendChild(lab);
      var tip = b.label + ' discount: ' + fmtInt(b.lines) + ' lines, sales ' +
        fmtFullMoney(b.sales) + ' (' + fmtPct(b.share, 0) + ' of sales), profit ' +
        fmtFullMoney(b.profit) + ', ratio ' + fmtPct(b.ratio);
      if (b.ratio !== null) {
        var frac = span > 0 ? Math.abs(b.ratio) / span : 0;
        var bw = Math.max(2, frac * areaW);
        var bx = b.ratio >= 0 ? zeroX : zeroX - bw;
        var rect = svgEl('rect', {
          x: bx.toFixed(1), y: y + 4, width: bw.toFixed(1), height: 14, rx: 3,
          fill: b.ratio >= 0 ? '#16a34a' : '#e8590c'
        });
        svgTitle(rect, tip);
        svg.appendChild(rect);
        var vt = svgEl('text', {
          x: (b.ratio >= 0 ? bx + bw + 5 : bx - 5).toFixed(1), y: yc + 4,
          class: 'bar-val', 'text-anchor': b.ratio >= 0 ? 'start' : 'end'
        });
        vt.textContent = fmtPct(b.ratio);
        svgTitle(vt, tip);
        svg.appendChild(vt);
      }
      var sub = svgEl('text', { x: w - 4, y: y + 26, class: 'bar-val', 'text-anchor': 'end' });
      sub.textContent = fmtMoney(b.sales) + ' · ' + fmtPct(b.share, 0) + ' of sales';
      svgTitle(sub, tip);
      svg.appendChild(sub);
    });
    c.textContent = '';
    c.appendChild(svg);
  }

  /* ---------- region × category heatmap ---------- */
  function heatColor(ratio) {
    if (ratio === null || isNaN(ratio)) return '#f8fafc';
    var base, a;
    if (ratio >= 0) {
      base = '37,99,235';
      a = 0.10 + 0.55 * Math.min(Math.abs(ratio), 0.35) / 0.35;
    } else {
      base = '232,89,12';
      a = 0.12 + 0.6 * Math.min(Math.abs(ratio), 0.25) / 0.25;
    }
    return 'rgba(' + base + ',' + a.toFixed(2) + ')';
  }
  function renderHeat(ctx) {
    var regions = state.meta.regions, cats = state.meta.categories;
    var total = 0, lossCount = 0, best = null;
    regions.forEach(function (rn) {
      cats.forEach(function (cn) {
        var g = ctx.cells[rn + '|' + cn];
        if (!g) return;
        total++;
        if (g.ratio !== null && g.ratio < 0) lossCount++;
        if (g.ratio !== null && (!best || g.ratio > best.g.ratio)) best = { r: rn, c: cn, g: g };
      });
    });
    el('heat-title').textContent = lossCount > 0
      ? lossCount + ' of ' + total + ' region × category combos lose money'
      : (best ? best.c + ' in ' + best.r + ' is the strongest combo at ' + fmtPct(best.g.ratio)
              : 'Region × Category profit ratio');
    var c = el('heat-chart');
    c.textContent = '';
    if (!ctx.cur.length) { emptyMsg(c); return; }
    var grid = document.createElement('div');
    grid.className = 'heat';
    grid.style.gridTemplateColumns = '76px repeat(' + cats.length + ', 1fr)';
    function lab(t) {
      var d = document.createElement('div');
      d.className = 'hlab';
      d.textContent = t;
      grid.appendChild(d);
    }
    lab('');
    cats.forEach(lab);
    regions.forEach(function (rn) {
      lab(rn);
      cats.forEach(function (cn) {
        var g = ctx.cells[rn + '|' + cn];
        var d = document.createElement('div');
        d.className = 'hcell';
        if (state.filters.region === rn && state.filters.category === cn) d.classList.add('on');
        if (!g) {
          d.style.background = '#f8fafc';
          d.textContent = '–';
          d.title = rn + ' × ' + cn + ': no data';
        } else {
          d.style.background = heatColor(g.ratio);
          var main = document.createElement('span');
          main.textContent = fmtPct(g.ratio);
          var sub = document.createElement('span');
          sub.className = 'hsub';
          sub.textContent = fmtMoney(g.sales);
          d.appendChild(main);
          d.appendChild(sub);
          d.title = rn + ' × ' + cn + ': ratio ' + fmtPct(g.ratio) + ', sales ' +
            fmtFullMoney(g.sales) + ', profit ' + fmtFullMoney(g.profit) + ' — click to filter';
        }
        d.addEventListener('click', function () {
          if (state.filters.region === rn && state.filters.category === cn) {
            state.filters.region = 'All';
            state.filters.category = 'All';
          } else {
            state.filters.region = rn;
            state.filters.category = cn;
          }
          renderAll();
        });
        grid.appendChild(d);
      });
    });
    c.appendChild(grid);
  }
  /* ---------- profit by sub-category ---------- */
  function renderSubcat(ctx) {
    var list = ctx.bySubcat;
    var worst = list.length ? list[list.length - 1] : null;
    var best = list.length ? list[0] : null;
    el('subcat-title').textContent =
      (worst && worst.profit < 0)
        ? trunc(best.key, 14) + ' leads profit; ' + trunc(worst.key, 14) + ' drags it (' + fmtMoney(worst.profit) + ')'
        : (best ? trunc(best.key, 14) + ' leads profit at ' + fmtMoney(best.profit) : 'Profit by Sub-Category');
    var c = el('subcat-chart');
    if (!ctx.cur.length) { emptyMsg(c); return; }
    var items = list.map(function (g) {
      return {
        label: g.key,
        value: g.profit,
        color: g.profit >= 0 ? '#16a34a' : '#e8590c',
        display: fmtMoney(g.profit),
        tip: g.key + ': profit ' + fmtFullMoney(g.profit) + ', sales ' + fmtFullMoney(g.sales) + ', ratio ' + fmtPct(g.ratio),
        active: false,
        key: g.key
      };
    });
    hbars(c, items, null);
  }

  /* ---------- top lists ---------- */
  function fillList(ol, groups, map) {
    ol.textContent = '';
    if (!groups.length) {
      var none = document.createElement('li');
      none.textContent = '— none in this selection';
      ol.appendChild(none);
      return;
    }
    groups.forEach(function (g) {
      var it = map(g);
      var li = document.createElement('li');
      if (it.neg) li.className = 'neg';
      var nm = document.createElement('span');
      nm.className = 't-name';
      nm.textContent = it.name;
      nm.title = it.tip;
      var v = document.createElement('span');
      v.className = 't-val';
      v.textContent = it.val;
      v.title = it.tip;
      li.appendChild(nm);
      li.appendChild(v);
      ol.appendChild(li);
    });
  }
  function renderTops(ctx) {
    var loss = ctx.lossProducts, cust = ctx.topCustomers;
    el('loss-title').textContent = loss.length
      ? 'Top loss-making products — worst ' + fmtMoney(loss[0].profit)
      : 'No loss-making products in this selection';
    el('cust-title').textContent = cust.length
      ? trunc(cust[0].key, 14) + ' tops customers with ' + fmtMoney(cust[0].sales)
      : 'Top 5 customers';
    fillList(el('loss-list'), loss, function (g) {
      return {
        name: g.key, val: fmtMoney(g.profit), neg: true,
        tip: g.key + ': profit ' + fmtFullMoney(g.profit) + ' on sales ' + fmtFullMoney(g.sales)
      };
    });
    fillList(el('cust-list'), cust, function (g) {
      return {
        name: g.key, val: fmtMoney(g.sales), neg: false,
        tip: g.key + ': sales ' + fmtFullMoney(g.sales) + ', profit ' + fmtFullMoney(g.profit)
      };
    });
  }
  /* ---------- insights ---------- */
  function buildInsights(ctx) {
    var out = [];
    var f = state.filters;
    if (f.region === 'All' && ctx.byRegion.length) {
      var l = ctx.byRegion[0];
      out.push(l.key + ' leads region sales with ' + fmtMoney(l.sales) + ' (' + fmtPct(l.share) +
        ') at a ' + fmtPct(l.ratio) + ' profit ratio.');
    } else if (ctx.byCategory.length) {
      var cc = ctx.byCategory[0];
      out.push(cc.key + ' leads category sales with ' + fmtMoney(cc.sales) + ' (' + fmtPct(cc.share) +
        ') at a ' + fmtPct(cc.ratio) + ' profit ratio.');
    }
    var sd = pctChange(ctx.kpiY.sales, ctx.kpiP.sales);
    if (sd !== null) {
      out.push(ctx.focusYear + ' sales ' + (sd >= 0 ? 'grew ' : 'fell ') + fmtPct(Math.abs(sd)) +
        ' vs ' + ctx.priorYear + ' (' + fmtMoney(ctx.kpiP.sales) + ' → ' + fmtMoney(ctx.kpiY.sales) + ').');
    }
    var worst = ctx.bySubcat.length ? ctx.bySubcat[ctx.bySubcat.length - 1] : null;
    if (worst && worst.profit < 0) {
      out.push(worst.key + ' is the biggest profit drag at ' + fmtMoney(worst.profit) +
        ' (' + fmtPct(worst.ratio) + ' ratio).');
    }
    var hi = ctx.bands[3], none = ctx.bands[0];
    if (hi.sales > 0 && hi.ratio !== null && none.ratio !== null) {
      out.push('Order lines discounted above 40% run at ' + fmtPct(hi.ratio) +
        ' margin vs ' + fmtPct(none.ratio) + ' for undiscounted lines.');
    }
    var ms = seriesFromAgg(ctx.mCur, 'sales');
    var pi = -1, pv = null, i;
    for (i = 0; i < 12; i++) {
      if (ms[i] !== null && !isNaN(ms[i]) && (pv === null || ms[i] > pv)) { pv = ms[i]; pi = i; }
    }
    if (pv !== null && pv > 0) {
      out.push(MONTHS[pi] + ' is the peak sales month at ' + fmtMoney(pv) + '.');
    }
    if (ctx.topCustomers.length) {
      out.push(ctx.topCustomers[0].key + ' is the top customer with ' +
        fmtMoney(ctx.topCustomers[0].sales) + ' in sales.');
    }
    return out.slice(0, 5);
  }
  function renderInsights(ctx) {
    var ul = el('insights');
    ul.textContent = '';
    var list = buildInsights(ctx);
    if (!list.length) {
      var li = document.createElement('li');
      li.textContent = 'No data for this selection.';
      ul.appendChild(li);
      return;
    }
    list.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      ul.appendChild(li);
    });
  }
  /* ---------- states ---------- */
  function showError(msg) {
    el('error-msg').textContent = msg;
    el('error').classList.remove('hidden');
    el('content').classList.add('hidden');
  }
  function hideError() { el('error').classList.add('hidden'); }
  function showLoading() {
    el('loading').classList.remove('hidden');
    el('content').classList.add('hidden');
  }
  function hideLoading() { el('loading').classList.add('hidden'); }

  boot();
})();