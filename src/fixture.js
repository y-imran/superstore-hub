/*
 * Superstore sample rows - shared fixture, used by:
 *   Resources/dev/mock-tableau.js   (browser: dev preview harness)
 *   Resources/dev/build-public.js   (node: bakes data/rows.json for the public build)
 *
 * Deterministic (fixed seed). Built from the real 2026 region x category aggregates and the
 * real per-year totals, so headline numbers match the live datasource ($745.6K sales,
 * $95.9K profit, 1,723 orders for 2026) while line-level detail is synthetic.
 * Row keys match what content/src/app.js parseRow() expects.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.buildSuperstoreRows = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SEED = 20261208;
  function rnd() {
    SEED = (SEED * 1664525 + 1013904223) % 4294967296;
    return SEED / 4294967296;
  }
  function pickOne(a) { return a[Math.floor(rnd() * a.length) % a.length]; }

  // real 2026 aggregates (VDS: Superstore Datasource, full year)
  var CELLS = [
    { region: 'West', category: 'Office Supplies', sales: 87744.19, profit: 23493.01 },
    { region: 'West', category: 'Technology', sales: 96341.72, profit: 19038.97 },
    { region: 'West', category: 'Furniture', sales: 74155.12, profit: 2892.83 },
    { region: 'East', category: 'Office Supplies', sales: 67469.60, profit: 12431.04 },
    { region: 'East', category: 'Technology', sales: 87444.21, profit: 19395.58 },
    { region: 'East', category: 'Furniture', sales: 61653.23, profit: 2253.82 },
    { region: 'Central', category: 'Office Supplies', sales: 58849.13, profit: 38.56 },
    { region: 'Central', category: 'Technology', sales: 43805.31, profit: 8746.65 },
    { region: 'Central', category: 'Furniture', sales: 45199.15, profit: -1213.01 },
    { region: 'South', category: 'Office Supplies', sales: 39772.51, profit: 5780.42 },
    { region: 'South', category: 'Technology', sales: 44827.92, profit: 3652.89 },
    { region: 'South', category: 'Furniture', sales: 38305.43, profit: -584.40 }
  ];

  // real per-year shape (SUM Sales, SUM Profit, distinct Orders)
  var YEARS = [
    { year: 2026, orders: 1723, sales: 745567.53, profit: 95926.35 },
    { year: 2025, orders: 1340, sales: 613933.58, profit: 82665.20 },
    { year: 2024, orders: 1053, sales: 472993.03, profit: 62020.97 },
    { year: 2023, orders: 995, sales: 494040.21, profit: 51684.30 }
  ];

  var SUB = {
    Furniture: ['Bookcases', 'Chairs', 'Tables', 'Furnishings'],
    'Office Supplies': ['Appliances', 'Art', 'Binders', 'Envelopes', 'Fasteners',
      'Labels', 'Paper', 'Storage', 'Supplies'],
    Technology: ['Accessories', 'Copiers', 'Machines', 'Phones']
  };
  var PRODUCTS = {
    Bookcases: ['Riverside Palais Royal Lawyers Bookcase', 'Bush Birmingham Collection Bookcase'],
    Chairs: ['Global Deluxe Task Chair', 'Novimex Swivel Fabric Task Chair'],
    Tables: ['Bevis Conference Table', 'Barricks Conference Table'],
    Furnishings: ['Eldon Shelf Savers Cubby Storage', 'Deflect-o EconoMat Chairmat'],
    Appliances: ['Hoover Portapower Portable Vacuum', 'Eureka Disposable Bags for Sanitaire'],
    Art: ['Newell 322 Permanent Marker', 'Sanford Uni-Ball Gel Impact'],
    Binders: ['Avery Heavy-Duty View Binder', 'GBC DocuBind P50 Binding System'],
    Envelopes: ['Kraft Clasp Envelope 9.5 x 12.5', 'Jiffy Padded Mailer Self-Seal'],
    Fasteners: ['Advantus Push Pins', 'Ideal Clamps Bagged Clamps'],
    Labels: ['Avery Laser Address Labels', 'Self-Adhesive Address Labels'],
    Paper: ['Xerox 1987 Premium Copy Paper', 'HP Office Paper Letter 8.5 x 11'],
    Storage: ['Tenex Filing Cabinet File Frame', 'Iceberg Mobile File Cart'],
    Supplies: ['Fiskars Scissors 8" Stainless', 'Staples Standard Staples'],
    Accessories: ['Logitech MK550 Wireless Keyboard', 'Kensington Orbit Trackball'],
    Copiers: ['Canon PC1060 Personal Copier', 'Sharp AL-1530CS Digital Copier'],
    Machines: ['Lexmark MX611dhe Monochrome Laser Printer',
      'Cubify CubeX 3D Printer Triple Head Print',
      'Ibico EPK21 Electric Binding System',
      'Martin Yale Chadless Opener Electric Letter Opener',
      'Fellows PB500 Electric Punch Plastic Comb Binding Machine'],
    Phones: ['Samsung Galaxy Note 4', 'Apple iPhone 5S', 'Nokia Lumia 925']
  };
  var CUSTOMERS = ['Raymond Buch', 'Tom Ashbrook', 'Hunter Lopez', 'Seth Vernon',
    'Grant Thornton', 'Barry Gonzalez', 'Christine Kargatis', 'Ken Black',
    'Sanjit Engle', 'Ritsa Hightower', 'Darrin Van Huff', 'Tracy Blumstein',
    'Adrian Barton', 'Anne McFarland', 'Brenda Bowman', 'Carl Jackson',
    'Cindy Chapman', 'Dan Reichenbach', 'Denise Collins', 'Eric Murdock',
    'Erin Lounsbury', 'Frank Merwin', 'Gary Zandusky', 'Helen Abelman',
    'Irene Hoffman', 'Jim Radford', 'Joel Eaton', 'Karen Daniels',
    'Kelly Lampkin', 'Laura Owen', 'Lynn Kwiatkowski', 'Marty Kuhn',
    'Nancy Walker', 'Olivia Burns', 'Pamela Coakley', 'Paul Vickers',
    'Ralph Arnett', 'Rose Martin', 'Steve Carroll', 'Tamara Willingham'];
  var SEGMENTS = ['Consumer', 'Corporate', 'Home Office'];
  var MONTHS = [5, 4, 6, 5, 5, 6, 5, 6, 8, 9, 11, 8];

  function daysInMonth(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
  function isoDate(y, m, d) {
    return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  function buildRows() {
    var rows = [], seq = 0;
    YEARS.forEach(function (y) {
      var scale = y.sales / 745567.53;
      // per-cell year factors, then normalise: cells move at different rates (YoY varies by
      // region/category) while year totals stay exact
      var targets = CELLS.map(function (c) {
        return {
          region: c.region, category: c.category,
          sales: c.sales * scale * (0.74 + 0.52 * rnd()),
          profit: c.profit * scale * (0.68 + 0.64 * rnd())
        };
      });
      function normalise(key, total) {
        var sum = targets.reduce(function (a, t) { return a + t[key]; }, 0);
        var f = sum !== 0 ? total / sum : 0;
        targets.forEach(function (t) { t[key] = t[key] * f; });
      }
      normalise('sales', y.sales);
      normalise('profit', y.profit);
      var totalCellSales = targets.reduce(function (a, t) { return a + t.sales; }, 0);
      var ordersLeft = y.orders;
      targets.forEach(function (cell, ci) {
        var last = ci === targets.length - 1;
        var cellOrders = last ? ordersLeft
          : Math.max(1, Math.round(y.orders * (cell.sales / totalCellSales)));
        cellOrders = Math.min(cellOrders, Math.max(1, ordersLeft - (targets.length - 1 - ci)));
        ordersLeft -= cellOrders;
        var sTarget = cell.sales, pTarget = cell.profit, lines = [];
        for (var o = 0; o < cellOrders; o++) {
          var nLines = 1 + (rnd() < 0.45 ? 1 : 0) + (rnd() < 0.12 ? 1 : 0);
          for (var li = 0; li < nLines; li++) {
            var sub = pickOne(SUB[cell.category]);
            var month = 0, acc = 0, tw = MONTHS.reduce(function (a, b) { return a + b; }, 0);
            var r = rnd() * tw;
            for (var mi = 0; mi < 12; mi++) { acc += MONTHS[mi]; if (r <= acc) { month = mi; break; } }
            var dr = rnd();
            var disc = dr < 0.46 ? 0
              : dr < 0.86 ? 0.1 + rnd() * 0.1
                : dr < 0.95 ? 0.21 + rnd() * 0.19
                  : 0.41 + rnd() * 0.29;
            lines.push({
              oid: 'CA-' + y.year + '-' + String(seq + o).padStart(5, '0'),
              date: isoDate(y.year, month, 1 + Math.floor(rnd() * daysInMonth(y.year, month))),
              region: cell.region, segment: pickOne(SEGMENTS), category: cell.category,
              sub: sub, product: pickOne(PRODUCTS[sub]), customer: pickOne(CUSTOMERS),
              disc: Math.round(disc * 100) / 100,
              w: 0.35 + rnd()
            });
          }
        }
        var wSum = lines.reduce(function (a, l) { return a + l.w; }, 0);
        lines.forEach(function (l) { l.sales = sTarget * l.w / wSum; });
        // profit: cell ratio pulled down by discount + jitter, so deep discounts lose money
        var cellRatio = sTarget !== 0 ? pTarget / sTarget : 0;
        var avgDisc = lines.reduce(function (a, l) { return a + l.disc; }, 0) / (lines.length || 1);
        lines.forEach(function (l) {
          l.profit = l.sales * (cellRatio + 2.4 * (avgDisc - l.disc) + (rnd() - 0.5) * 0.28);
        });
        var pSum = lines.reduce(function (a, l) { return a + l.profit; }, 0);
        var residual = pTarget - pSum;
        lines.forEach(function (l, i) {
          l.profit += residual * (lines.length > 1 ? (i === 0 ? 1 : 0) : 1);
          rows.push({
            'Order ID': l.oid, 'Order Date': l.date, Region: l.region, Segment: l.segment,
            Category: l.category, 'Sub-Category': l.sub, 'Product Name': l.product,
            'Customer Name': l.customer,
            Sales: Math.round(l.sales * 1e4) / 1e4,
            Profit: Math.round(l.profit * 1e4) / 1e4,
            Discount: l.disc
          });
        });
        seq += cellOrders;
      });
    });
    return rows;
  }

  buildRows.YEARS = YEARS;
  buildRows.CELLS = CELLS;
  return buildRows;
});
