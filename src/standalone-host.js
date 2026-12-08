/*
 * Standalone host shim - the piece that lets the *same* app.js run outside Tableau.
 *
 * content/src/app.js only ever talks to tableau.extensions:initializeAsync(),
 * workbook.getAllDataSourcesAsync() and ds.queryAsync(). This file installs a stub with
 * exactly that surface, backed by rows you pass in, so the app renders in a plain browser
 * (dev harness) or as a framed static site on GitHub Pages (public build).
 *
 * Used by:
 *   Resources/dev/mock-tableau.js  (dev preview harness)
 *   Public/src/standalone.js       (public build, baked rows.json)
 */
(function () {
  'use strict';

  // getRows: function returning rows, or a promise of them.
  // name:    shown in the app footer as the data source.
  window.__installStandaloneHost = function (getRows, name) {
    window.tableau = {
      extensions: {
        initializeAsync: function () { return Promise.resolve(); },
        workbook: {
          getAllDataSourcesAsync: function () {
            return Promise.resolve([{
              name: name || 'Superstore sample',
              queryAsync: function () {
                return Promise.resolve(typeof getRows === 'function' ? getRows() : getRows)
                  .then(function (rows) { return { data: rows || [] }; });
              }
            }]);
          }
        }
      }
    };
    return window.tableau;
  };
})();
