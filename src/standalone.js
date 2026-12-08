/*
 * Public build bootstrap (copied into Public/src/ by build-public.js).
 *
 * Installs the standalone host only when there is no real Tableau host, so the same file
 * works in an extension zone and as a framed static page. Rows come from data/rows.json,
 * with the bundled fixture as a fallback (covers file:// and a missing/blocked JSON).
 */
(function () {
  'use strict';

  var hasHost = !!(window.tableau && window.tableau.extensions &&
    typeof window.tableau.extensions.initializeAsync === 'function');
  if (hasHost) return; // real host wins

  var rowsPromise = fetch('data/rows.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('rows.json ' + r.status); return r.json(); })
    .then(function (rows) { return rows && rows.length ? rows : fallback(); })
    .catch(fallback);

  function fallback() {
    return (typeof window.buildSuperstoreRows === 'function') ? window.buildSuperstoreRows() : [];
  }

  window.__installStandaloneHost(
    function () { return rowsPromise; },
    'Superstore sample (static build)'
  );
})();
