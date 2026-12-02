// Portfolio copy of Ark Dashboard: static and read-only.
// Loaded before app.js. It answers the page's API calls from snapshot.json and refuses
// every action. snapshot.json is either the --demo fixtures (build.sh) or, when it says
// "public": true, a cleaned real snapshot that Ark pushes every 15 minutes
// (deploy/public-snapshot). The banner says how old the snapshot is.
(() => {
  const realFetch = window.fetch.bind(window);
  const READ_ONLY = "You don't have permission to do that. This is a read-only copy of my home lab dashboard.";
  let snapshot = null;
  const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

  // The page works out states and ages at the moment the report was taken, so nothing is
  // shifted and every time on the page is the real one.
  window.arkCopy = {now: () => snapshot ? Date.parse(snapshot.taken_at) : Date.now()};

  // The public report leaves some values out on purpose (deploy/public-snapshot). Mark them
  // private, so the copy keeps every card of the real page and claims nothing about them.
  const withheld = (id, name, kind, depends) => ({id, name, kind, depends_on: depends, state: 'disabled',
    summary: 'Private', explanation: 'Not published.', data: {private: true}});
  const SSH = ['powerstation', 'cachyos-x8664', 'atlas'];
  function complete(status) {
    if (!snapshot.public) return status;   // the demo data has every field
    const checks = status.checks || [];
    const find = id => checks.find(check => check.id === id);
    const data = (id, fields) => { const check = find(id); if (check) check.data = {...check.data, ...fields}; };
    for (const id of SSH) data(id, {ssh_reachable: 'private'});
    for (const check of checks) if (check.kind === 'host') check.data = {...check.data, updates: {private: true}};
    data('tailscale', {self_offers_exit_node: 'private'});
    data('spark', {version: 'private'});
    data('internet', {target: 'www.cloudflare.com'});
    data('minecraft', {host: 'atlas', atlas_online: find('atlas')?.data?.tailscale_online});
    const extra = [withheld('forgejo', 'Forgejo', 'forgejo', ['ark']), withheld('certificates', 'Certificates', 'certificates', ['tailscale']),
      ...SSH.map(id => withheld(`ssh-${id}`, `${find(id)?.name || id} SSH`, 'ssh', [id]))];
    status.checks = [...checks, ...extra.filter(check => !find(check.id))];
    return status;
  }

  async function status() {
    snapshot = await realFetch('./snapshot.json', {cache: 'no-store'}).then(r => r.json());
    banner();
    return json(200, complete(snapshot.status));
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
      note.textContent = 'Portfolio copy with made-up data, controls disabled. The real dashboard runs privately on my home server.';
      return;
    }
    const taken = new Date(snapshot.taken_at);
    const minutes = Math.max(0, Math.round((Date.now() - taken) / 60_000));
    const at = taken.toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
    const age = minutes < 1 ? 'just now' : minutes < 90 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
    note.textContent = minutes <= 2 * (snapshot.every_minutes || 15) + 5
      ? `Real data from my home lab. Snapshot ${age} (${at}), refreshed every ${snapshot.every_minutes || 15} min. Read-only, controls disabled`
      : `Real data from my home lab. Last snapshot ${age} (${at}). The server that publishes it is probably asleep to save power. Read-only, controls disabled`;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const note = document.createElement('div');
    note.className = 'portfolio-note';
    note.setAttribute('role', 'note');
    note.textContent = 'Read-only copy, controls disabled';
    document.body.prepend(note);
    banner();
  });
})();
