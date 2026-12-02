// Portfolio copy of Ark Dashboard: static and read-only.
// Loaded before app.js. It answers the page's API calls from snapshot.json and refuses
// every action. snapshot.json is either the --demo fixtures (build.sh) or, when it says
// "public": true, a cleaned real snapshot that Ark pushes every 15 minutes
// (deploy/public-snapshot). Timestamps are moved to "now" so the page does not mark every
// check stale; the banner says how old the snapshot really is.
(() => {
  const realFetch = window.fetch.bind(window);
  const READ_ONLY = "You don't have permission to do that. This is a read-only copy of my home lab dashboard.";
  let snapshot = null;
  const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

  // Shift every time in the snapshot by (now - when it was taken): ISO strings, and
  // Unix seconds within a month of the snapshot (graph samples, deadlines).
  function shift(value, offsetMs, takenS) {
    if (typeof value === 'string' && ISO.test(value)) return new Date(Date.parse(value) + offsetMs).toISOString();
    if (typeof value === 'number' && Math.abs(value - takenS) < 31 * 86400) return value + Math.round(offsetMs / 1000);
    if (typeof value === 'number' && Math.abs(value / 1000 - takenS) < 31 * 86400) return value + offsetMs;
    if (Array.isArray(value)) return value.map(v => shift(v, offsetMs, takenS));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shift(v, offsetMs, takenS)]));
    return value;
  }

  async function status() {
    snapshot = await realFetch('./snapshot.json', {cache: 'no-store'}).then(r => r.json());
    banner();
    const taken = Date.parse(snapshot.taken_at);
    return json(200, shift(snapshot.status, Date.now() - taken, taken / 1000));
  }

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const method = (init.method || input.method || 'GET').toUpperCase();
    if (url.origin !== location.origin) return Promise.reject(new TypeError(READ_ONLY));   // no ntfy.sh, no Spark
    if (url.pathname.endsWith('/api/v1/status')) return status();
    if (url.pathname.includes('/api/v1/')) return json(method === 'GET' ? 404 : 403, {error: {code: 'read_only', message: READ_ONLY}});
    return realFetch(input, init);
  };

  // No offline worker: it would cache this copy and try to update from a server that is not there.
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
    register: () => Promise.reject(new Error('disabled')), addEventListener() {}, getRegistrations: async () => [],
  }});

  function banner() {
    const note = document.querySelector('.portfolio-note');
    if (!note || !snapshot) return;
    if (!snapshot.public) {
      note.textContent = 'Portfolio copy · made-up data · controls disabled. The real dashboard runs privately on my home server.';
      return;
    }
    const taken = new Date(snapshot.taken_at);
    const minutes = Math.max(0, Math.round((Date.now() - taken) / 60_000));
    const at = taken.toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
    const age = minutes < 1 ? 'just now' : minutes < 90 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
    note.textContent = minutes <= 2 * (snapshot.every_minutes || 15) + 5
      ? `Real data from my home lab · snapshot ${age} (${at}), refreshed every ${snapshot.every_minutes || 15} min · read-only, controls disabled`
      : `Real data from my home lab · last snapshot ${age} (${at}). The server that publishes it is probably asleep to save power · read-only, controls disabled`;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const note = document.createElement('div');
    note.className = 'portfolio-note';
    note.setAttribute('role', 'note');
    note.textContent = 'Read-only copy · controls disabled';
    document.body.prepend(note);
    banner();
  });
})();
