export const STATES = Object.freeze({
  online: 'A recent check confirmed this component is available.',
  offline: 'The source explicitly reports that the device is offline.',
  unreachable: 'A connection could not be established; the device may still be powered on.',
  stale: 'The observation is too old to describe current health.',
  untested: 'This check has not yet produced verified evidence.',
  failed: 'The check completed with a failure or invalid response.',
  disabled: 'This capability is intentionally disabled.',
  stopped: 'The service is confirmed stopped; this can be expected for on-demand services.',
  unknown: 'The available evidence does not establish the state.'
});
export const ATTENTION = new Set(['offline', 'unreachable', 'stale', 'untested', 'failed', 'unknown']);
export const FEED_MAX_AGE_MS = 45_000;
export const stateName = value => Object.hasOwn(STATES, value) ? value : 'unknown';
export const titleCase = value => String(value || '').replace(/[_-]/g, ' ').replace(/^./, value => value.toUpperCase());
export const timestamp = value => typeof value === 'string' && value ? Date.parse(value) : NaN;
export function ageMS(value, now = Date.now()) { const date = timestamp(value); return Number.isFinite(date) ? Math.max(0, now - date) : NaN; }
export function relativeTime(value, now = Date.now()) {
  const age = ageMS(value, now);
  if (!Number.isFinite(age)) return 'Never observed';
  if (age < 5_000) return 'just now';
  if (age < 60_000) return `${Math.floor(age / 1_000)}s ago`;
  if (age < 3_600_000) return `${Math.floor(age / 60_000)}m ago`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)}h ago`;
  return `${Math.floor(age / 86_400_000)}d ago`;
}
export function fullTime(value) { const date = timestamp(value); return Number.isFinite(date) ? new Date(date).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'medium'}) : 'Never / no evidence'; }
export function duration(value) {
  if (!Number.isFinite(value) || value < 0) return 'Unknown';
  if (value < 60) return `${Math.floor(value)}s`;
  if (value < 3_600) return `${Math.floor(value / 60)}m`;
  if (value < 86_400) return `${Math.floor(value / 3_600)}h ${Math.floor(value % 3_600 / 60)}m`;
  return `${Math.floor(value / 86_400)}d ${Math.floor(value % 86_400 / 3_600)}h`;
}
export function bytes(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'Unknown';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.min(Math.floor(Math.log2(value || 1) / 10), units.length - 1);
  return `${(value / (1024 ** index)).toLocaleString(undefined, {maximumFractionDigits: index ? 1 : 0})} ${units[index]}`;
}
export function effectiveState(check, now = Date.now(), feedStale = false) {
  const state = stateName(check?.state);
  if (state === 'disabled' || state === 'untested') return state;
  const checked = timestamp(check?.checked_at);
  const source = timestamp(check?.source_time);
  const maxAge = Number.isFinite(check?.stale_after_seconds) && check.stale_after_seconds > 0 ? check.stale_after_seconds * 1_000 : FEED_MAX_AGE_MS;
  if (feedStale || (Number.isFinite(checked) && now - checked > maxAge) || (Number.isFinite(source) && now - source > maxAge)) return 'stale';
  if (state === 'online' && !Number.isFinite(checked)) return 'unknown';
  return state;
}
export function validateSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.checks) || !Array.isArray(raw.events) || !Number.isFinite(timestamp(raw.generated_at)) || !['read_only', 'controlled'].includes(raw.mode) || raw.api_version !== 'v1') throw new Error('invalid_snapshot');
  if (raw.controls != null && (!Array.isArray(raw.controls) || raw.controls.some(name => typeof name !== 'string'))) throw new Error('invalid_snapshot');
  const seen = new Set();
  for (const check of raw.checks) {
    if (!check || typeof check.id !== 'string' || !check.id || seen.has(check.id) || typeof check.name !== 'string' || typeof check.kind !== 'string' || !Object.hasOwn(STATES, check.state) || (check.depends_on != null && (!Array.isArray(check.depends_on) || check.depends_on.some(id => typeof id !== 'string'))) || (check.data != null && (typeof check.data !== 'object' || Array.isArray(check.data)))) throw new Error('invalid_check');
    seen.add(check.id);
  }
  for (const event of raw.events) {
    if (!event || typeof event !== 'object' || typeof event.message !== 'string' || !Number.isFinite(timestamp(event.at))) throw new Error('invalid_event');
  }
  return raw;
}
export function deriveSnapshot(snapshot, now = Date.now(), lastReceived = 0) {
  const generated = timestamp(snapshot?.generated_at);
  const feedStale = !snapshot || !Number.isFinite(generated) || now - generated > FEED_MAX_AGE_MS || now - lastReceived > FEED_MAX_AGE_MS;
  const checks = (snapshot?.checks || []).map(check => ({...check, display_state: effectiveState(check, now, feedStale)}));
  const counts = Object.fromEntries(Object.keys(STATES).map(state => [state, 0]));
  checks.forEach(check => counts[check.display_state]++);
  let overall = snapshot ? stateName(snapshot.overall) : 'unknown';
  if (feedStale && snapshot) overall = 'stale';
  else if (overall === 'online' && !checks.length) overall = 'unknown';
  else if (overall === 'online') overall = ['failed','unreachable','stale','offline','unknown','untested'].find(state => counts[state]) || overall;
  return {checks, counts, overall, feedStale};
}
export function groupFor(check) {
  if (['ark','device','powerstation','laptop','spark'].includes(check.kind)) return 'devices';
  if (['syncthing','backup'].includes(check.kind)) return 'storage';
  if (check.kind === 'tailscale' || check.kind === 'ssh') return 'network';
  return 'monitoring';
}
export function matchesCheck(check, search, state) {
  const haystack = `${check.id} ${check.name} ${check.kind} ${check.display_state} ${check.summary || ''} ${(check.depends_on || []).join(' ')}`.toLowerCase();
  return haystack.includes(search.trim().toLowerCase()) && (state === 'all' || (state === 'attention' ? ATTENTION.has(check.display_state) : state === check.display_state));
}
export function valueText(value, key = '') {
  if (value === null || value === undefined) return 'Unknown';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'Unknown';
    if (key.endsWith('_bytes')) return bytes(value);
    if (key.endsWith('_percent')) return `${value.toFixed(1)}%`;
    if (key.endsWith('_seconds')) return duration(value);
    return value.toLocaleString(undefined, {maximumFractionDigits: 2});
  }
  if (typeof value === 'string') return value.length > 2_000 ? `${value.slice(0, 2_000)}…` : value;
  return 'See details';
}

export function minecraftControl(controls, check) {
  const enabled = new Set(Array.isArray(controls) ? controls.filter(name => typeof name === 'string') : []);
  if (!enabled.has('minecraft.start') && !enabled.has('minecraft.stop')) return null;
  if (check?.display_state === 'stopped' && enabled.has('minecraft.start')) return {action: 'start', label: 'Start server'};
  if (check?.display_state === 'online' && enabled.has('minecraft.stop')) return {action: 'stop', label: 'Stop server'};
  return {action: null, label: '', reason: 'Controls appear when the server is confirmed running or stopped.'};
}
export function playerText(data) {
  const online = data?.players_online, max = data?.players_max;
  return Number.isInteger(online) && Number.isInteger(max) && online >= 0 && max >= 0 ? `${online} / ${max}` : null;
}
export function confirmText(action, data) {
  if (action === 'start') return 'Start Minecraft on Ark? It stops by itself after one hour with no players.';
  const online = data?.players_online;
  const who = !Number.isInteger(online) || online < 0 ? 'The player count is unavailable, so connected players may be disconnected'
    : online === 0 ? 'No players appear to be connected'
    : `About ${online} player${online === 1 ? ' is' : 's are'} connected and will be disconnected`;
  return `Stop Minecraft? ${who}. A backup runs after it stops.`;
}
export function syncthingControl(controls, check) {
  if (!Array.isArray(controls) || !controls.includes('syncthing.rescan')) return null;
  if (check?.display_state === 'online') return {action: 'syncthing.rescan', label: 'Rescan all folders'};
  return {action: null, reason: 'Rescan is available while the Syncthing status is current.'};
}

// ---- Machines (2026-11-30 restyle) ----
// Each card is one machine. "plan" says what being off means for it: a server or
// desktop that sleeps is off as planned, the phone simply is not connected, and Ark
// and Spark should always answer, so their silence is a problem.
export const MACHINES = Object.freeze([
  {id: 'ark', name: 'Ark', ssh: 'ark', plan: 'always', icon: 'ark', types: ['Storage', 'Hub'], role: 'Syncthing hub, Forgejo, backups and this dashboard. Suspends when idle.'},
  {id: 'powerstation', name: 'Powerstation', ssh: 'powerstation', plan: 'sleeps', icon: 'desk', types: ['Desk PC'], role: 'Desk PC. Pulls copies of the backups.'},
  {id: 'atlas', name: 'Atlas', ssh: 'atlas', plan: 'sleeps', icon: 'atlas', types: ['Server', 'Games'], role: 'Proxmox: VMs, CI runner and Minecraft. Powers off when idle.'},
  {id: 'cachyos-x8664', name: 'Laptop', ssh: 'laptop', plan: 'sleeps', icon: 'laptop', types: ['Laptop'], role: 'Laptop. Wakes Ark through Spark when away from home.'},
  {id: 'spark', name: 'Spark', ssh: '', plan: 'always', icon: 'spark', types: ['ESP32'], role: 'ESP32. Sends Wake-on-LAN to the servers.'},
  {id: 'phone', name: 'Phone', ssh: '', plan: 'roams', icon: 'phone', types: ['Phone'], role: 'Joins the tailnet while its Tailscale app is on.'}
]);

// look: on | off (asleep as planned, z's) | idle (not connected) | stale (stopped clock)
//       | warn (needs you) | unknown (?)
export function machineLook(machine, check, now = Date.now()) {
  if (!check) return {look: 'unknown', label: 'Not checked', group: 'unknown'};
  const state = check.display_state || 'unknown';
  if (state === 'online') return {look: 'on', label: 'On', group: 'on'};
  // "Last heard" is the age of the evidence: when the data was produced if the source says, else Ark's last good poll.
  if (state === 'stale') { const heard = check.source_time || check.last_success; return {look: 'stale', label: heard ? `Last heard ${relativeTime(heard, now)}` : 'Not heard from', group: 'stale'}; }
  if (state === 'offline' || state === 'stopped') {
    if (machine.plan === 'sleeps') return {look: 'off', label: 'Off · as planned', group: 'planned'};
    if (machine.plan === 'roams') return {look: 'idle', label: 'Not connected', group: 'planned'};
    return {look: 'warn', label: 'Off', group: 'needs'};
  }
  if (state === 'unreachable' || state === 'failed') return {look: 'warn', label: 'No answer', group: 'needs'};
  return {look: 'unknown', label: titleCase(state), group: 'unknown'};
}
export function countsLine(groups) {
  const n = {on: 0, needs: 0, unknown: 0, stale: 0, planned: 0};
  for (const group of groups) n[group] = (n[group] || 0) + 1;
  return [n.needs && `${n.needs} need${n.needs === 1 ? 's' : ''} you`, n.stale && `${n.stale} not heard from`, n.unknown && `${n.unknown} unknown`, n.on && `${n.on} on`, n.planned && `${n.planned} off as planned`].filter(Boolean).join(' · ');
}
export function syncing(sync) {
  return Array.isArray(sync?.data?.folders) && sync.data.folders.some(folder => ['syncing', 'sync-preparing'].includes(folder?.state) || Number(folder?.need_items) > 0);
}

// Backups: only each job's last success is known, not a history of nights. A night
// runs from noon to noon (local time), so a 03:00 run belongs to the night before.
// The night with the last success gets a tick; nights after it are empty, or amber
// once the job is older than its freshness limit; nights before it are unknown.
const DAY = 86_400_000;
const nightOf = time => { const d = new Date(time - DAY / 2); d.setHours(0, 0, 0, 0); return d.getTime(); };
export function backupNights(item, limitSeconds, now = Date.now(), count = 3) {
  const current = nightOf(now);
  const last = timestamp(item?.last_success_at);
  const late = Number.isFinite(last) && Number.isFinite(limitSeconds) && now - last > limitSeconds * 1000;
  const nights = [];
  for (let i = count - 1; i >= 0; i--) {
    const night = new Date(current); night.setDate(night.getDate() - i);
    const start = night.getTime();
    let mark = 'unknown';
    if (Number.isFinite(last)) {
      const lastNight = nightOf(last);
      mark = start === lastNight ? 'done' : start > lastNight ? (late ? 'late' : start === current ? 'pending' : 'none') : 'unknown';
    }
    nights.push({start, mark, label: night.toLocaleDateString(undefined, {month: 'short', day: 'numeric'})});
  }
  return nights;
}

// Powerstation wake (1.8.7): Ark wakes Powerstation after its nightly backup and
// starts the pull of the copy. One record per night, kept by the exporter.
const WAKE_OK = ['woke', 'woke-after-retry', 'already-on'];
const WAKE_WORDS = {woke: 'Woke', 'woke-after-retry': 'Woke on the retry', 'already-on': 'Was already on', failed: 'Did not wake',
  'no-backup': 'Not woken: Ark backup failed', missing: 'Not recorded'};
const PULL_WORDS = {ok: 'pull verified', stale: 'pull found an old backup', failed: 'pull failed', unknown: 'pull not confirmed'};
export function wakeText(record) {
  if (!record) return 'No wake recorded';
  const words = WAKE_WORDS[record.result] || 'Unknown result';
  return WAKE_OK.includes(record.result) ? `${words} · ${PULL_WORDS[record.pull_result] || 'pull not confirmed'}` : words;
}
export function wakeMark(night) {
  if (!night || night.result === 'missing') return 'unknown';
  if (night.result === 'failed') return 'failed';
  if (WAKE_OK.includes(night.result)) return night.pull_result === 'ok' ? 'done' : 'late';
  return 'late';
}
export function wakeNights(wake) {
  return (Array.isArray(wake?.nights) ? wake.nights : []).filter(night => /^\d{4}-\d{2}-\d{2}$/.test(night?.date || '')).map(night => {
    const [y, m, d] = night.date.split('-').map(Number);
    return {mark: wakeMark(night), words: wakeText(night), label: new Date(y, m - 1, d).toLocaleDateString(undefined, {month: 'short', day: 'numeric'})};
  });
}
// Last verified pull of Powerstation's copy: green within a day (plus slack for a
// late night), amber up to the 48-hour freshness limit, red after it.
export function copyAgeLook(item, now = Date.now()) {
  const at = timestamp(item?.last_success_at);
  if (!Number.isFinite(at)) return 'unknown';
  const hours = (now - at) / 3_600_000;
  return hours <= 26 ? 'on' : hours <= 48 ? 'warn' : 'bad';
}

// ---- Tasks (0.6.0). Mirrors internal/platform/actions.go: the server only accepts
// "<machine>.<verb>" names it built from its own config, and lists the enabled ones
// in snapshot.controls. Anything not listed names the machine the action targets.
// confirm: the question asked before anything is sent (none = runs on click).
// expect: the state the machine's check should reach afterwards, so the page can
// confirm the change from evidence instead of trusting the command.
const ON = ['online'];
export const TASKS = Object.freeze({
  wake: {label: 'Wake', group: 'power', allowed: ['offline', 'unreachable'], needs: m => `${m} is already on`, expect: 'online', wait: 36,
    working: m => `Asking Spark to wake ${m}…`},
  sleep: {label: 'Sleep', group: 'power', danger: true, expect: 'offline', wait: 18,
    confirm: m => `Put ${m} to sleep now? Its agent refuses if it is busy (syncing, backing up or players online).`},
  // Only shown under a Sleep that was refused as busy, so the reasons are on screen first.
  'sleep-force': {label: 'Force sleep', group: 'power', danger: true, expect: 'offline', wait: 18,
    confirm: m => `Force ${m} to sleep anyway? This skips the busy checks listed above, and anything still running there is cut off. VMs are still asked to stop cleanly first.`},
  'keep-awake': {label: 'Keep awake 1h', group: 'power'},
  'allow-sleep': {label: 'Allow sleep', group: 'power'},
  'updates-check': {label: 'Check for updates', group: 'care', working: () => 'Checking for updates. Nothing is installed…'},
  'updates-install': {label: 'Install updates', group: 'care',
    working: who => `Updating ${who}…`},
  'cancel-update-reboot': {label: 'Cancel automatic restart', group: 'care'},
  'logs-clean': {label: 'Clear old logs', group: 'care', confirm: m => `Delete old system logs on ${m}? Recent logs are kept.`},
  'restart-syncthing': {label: 'Restart Syncthing', group: 'services', confirm: m => `Restart Syncthing on ${m}? Syncing pauses for a few seconds.`},
  'restart-gatus': {label: 'Restart Gatus', group: 'services', confirm: m => `Restart Gatus on ${m}? Its checks pause for a few seconds.`},
  'restart-netdata': {label: 'Restart Netdata', group: 'services', confirm: m => `Restart Netdata on ${m}? Its graphs pause for a few seconds.`},
  'restart-playit': {label: 'Restart playit', group: 'services', confirm: m => `Restart playit on ${m}? Players outside the tailnet drop for a few seconds.`},
  backup: {label: 'Back up now', group: 'backup', confirm: () => 'Start a backup on Ark now? It can take up to 30 minutes.', working: () => 'Backing up. This can take up to 30 minutes…'},
  'offsite-copy': {label: 'Copy to Drive now', group: 'backup', confirm: () => 'Copy the backups to Drive now? It can take up to an hour.'},
  'restore-test': {label: 'Run a restore test', group: 'backup', confirm: () => 'Restore the latest backup into a scratch folder and compare it? Nothing live is touched.'},
  'pull-copies': {label: 'Pull backup copies', group: 'backup', confirm: () => 'Have Powerstation pull fresh copies of the backups now?'},
  'exit-node-on': {label: 'Offer exit node', group: 'network', confirm: () => 'Let tailnet devices send their internet traffic through Ark?'},
  'exit-node-off': {label: 'Stop exit node', group: 'network', danger: true, confirm: () => 'Stop offering Ark as an exit node? Devices using it lose internet until they switch.'},
  'speed-test': {label: 'Test speed', group: 'network', working: () => 'Downloading a test file…'},
  'minecraft-start': {label: 'Start Minecraft', group: 'services', check: 'minecraft', allowed: ['stopped'], needs: () => 'Needs the server stopped and Atlas on', expect: 'online', wait: 12,
    confirm: m => `Start Minecraft on ${m}? It stops by itself after one hour with no players.`},
  'minecraft-stop': {label: 'Stop Minecraft', group: 'services', check: 'minecraft', allowed: ['online'], needs: () => 'Needs the server running', expect: 'stopped', wait: 12, danger: true}
});
export const machineName = id => MACHINES.find(machine => machine.id === id)?.name || titleCase(id);
// Every way of naming a task the page knows about, so a control it has never heard of is ignored.
export function taskSpec(name) {
  if (name === 'syncthing.rescan') return {label: 'Rescan folders', group: 'sync', target: 'syncthing', check: 'syncthing', allowed: ON, needs: () => 'Needs a current Syncthing status'};
  if (name === 'minecraft.start' || name === 'minecraft.stop') {
    const start = name.endsWith('start');
    return {...TASKS[start ? 'minecraft-start' : 'minecraft-stop'], target: 'minecraft', host: 'ark'};
  }
  const [host, verb] = String(name).split('.');
  const task = TASKS[verb];
  if (!task || !MACHINES.some(machine => machine.id === host)) return null;
  return {...task, target: host, host, check: task.check || host, allowed: task.allowed || ON, needs: task.needs || (m => `Needs ${m} on`)};
}
// What a task button should do right now: run, or stay disabled with a plain reason.
export function taskOption(name, controls, checks) {
  const spec = taskSpec(name);
  if (!spec) return null;
  const who = machineName(spec.host || 'ark');
  const label = spec.label;
  if (!Array.isArray(controls)) return {name, spec, label, ready: false, reason: 'Read-only'};
  if (!controls.includes(name)) return {name, spec, label, ready: false, reason: `Not set up on ${who}`, setup: false};
  const checkId = spec.host === 'cachyos-x8664' ? `host-${spec.host}` : spec.check;
  const check = (checks || []).find(item => item.id === checkId);
  if (!check || !spec.allowed.includes(check.display_state)) return {name, spec, label, ready: false, reason: spec.needs(who)};
  return {name, spec, label, ready: true, confirm: spec.confirm?.(who), working: spec.working?.(who) || `${label}…`};
}

// Per-machine report from ark-agent (check "host-<id>")
export const DISK_ALERT = 85;
export const hotDisks = data => (Array.isArray(data?.disks) ? data.disks : []).filter(disk => Number.isFinite(disk?.used_percent) && disk.used_percent > DISK_ALERT);
// One series of the last hour, as [time, value] pairs with gaps for missing samples.
export function series(history, key) {
  const t = Array.isArray(history?.t) ? history.t : [], v = Array.isArray(history?.[key]) ? history[key] : [];
  const n = Math.min(t.length, v.length, 240), out = [];
  for (let i = 0; i < n; i++) {
    const time = t[t.length - n + i] * 1000, value = v[v.length - n + i];
    if (Number.isFinite(time)) out.push([time, Number.isFinite(value) ? value : null]);
  }
  return out;
}
// SVG path for a series inside a w×h box; null values break the line.
export function sparkPath(points, w, h, min = 0, max = 100) {
  if (points.length < 2) return '';
  const t0 = points[0][0], t1 = points.at(-1)[0], span = Math.max(1, t1 - t0), range = Math.max(1e-9, max - min);
  let d = '', pen = false;
  for (const [time, value] of points) {
    if (value === null) { pen = false; continue; }
    const x = ((time - t0) / span * w).toFixed(1), y = (h - (Math.min(max, Math.max(min, value)) - min) / range * h).toFixed(1);
    d += `${pen ? 'L' : 'M'}${x} ${y}`; pen = true;
  }
  return d;
}

// ---- Exploded view on a card's back (web template rule 6): each machine comes apart into its
// own parts. A part is [left, top, width, height, lift, shape, role] in a 96 x 68 drawing;
// shape is '' (rounded box), 'case' (the whole drawing) or 'round'; role names the stat bar
// that turns the part amber (cpu, ram, disk, temp), so a full disk lights the drives.
export const PARTS = Object.freeze({
  ark: [[0, 0, 96, 68, 0, 'case'], [8, 8, 80, 52, 14], [14, 14, 68, 10, 30, '', 'disk'], [14, 29, 68, 10, 40, '', 'disk'], [14, 44, 68, 10, 50, '', 'disk']],
  atlas: [[0, 0, 96, 68, 0, 'case'], [8, 8, 80, 52, 16], [12, 12, 8, 44, 30, '', 'ram'], [76, 12, 8, 44, 30, '', 'ram'], [34, 20, 28, 28, 30, '', 'cpu'], [33, 19, 30, 30, 52, 'round', 'temp']],
  powerstation: [[0, 0, 96, 68, 0, 'case'], [8, 8, 80, 52, 16], [14, 12, 30, 18, 34, '', 'cpu'], [10, 40, 76, 14, 34, '', 'disk'], [56, 8, 26, 26, 52, 'round', 'temp']],
  'cachyos-x8664': [[0, 0, 96, 68, 0, 'case'], [8, 8, 80, 52, 12], [12, 14, 30, 12, 26, '', 'disk'], [12, 34, 30, 8, 26, '', 'ram'], [50, 14, 20, 20, 26, '', 'cpu'], [68, 38, 18, 18, 42, 'round', 'temp']],
  spark: [[18, 10, 60, 48, 0], [38, 24, 20, 20, 20, '', 'cpu'], [66, 2, 12, 12, 36, 'round']],
  phone: [[28, 0, 40, 68, 0, 'case'], [32, 4, 32, 60, 12], [34, 20, 28, 34, 24], [34, 6, 28, 12, 34, '', 'cpu'], [52, 8, 8, 8, 48, 'round']]
});

// Depth for the lamp (template "Depth"): each part's height in the drawing (lv, 0 to 1), its
// drop to the part right under it (dz) and how far that part reaches past it on each side, so
// the part's shadow lands on it and is cut off where it ends. Computed from the drawing's own
// numbers, never from the screen, so tilts and flips do not change it.
export function partDepth(parts) {
  const box = parts.map(([l, t, w, h, z]) => ({l, t, r: l + w, b: t + h, z}));
  const top = Math.max(1, ...box.map(p => p.z));
  return box.map(p => {
    const under = box.filter(q => q.z < p.z && q.l <= p.l && q.t <= p.t && q.r >= p.r && q.b >= p.b).sort((a, b) => b.z - a.z)[0];
    const depth = {lv: +(p.z / top).toFixed(2), dz: p.z - (under ? under.z : 0)};
    return under ? {...depth, rl: p.l - under.l, rt: p.t - under.t, rr: under.r - p.r, rb: under.b - p.b} : depth;
  });
}

// The stat bars on a card's back: CPU, RAM, the fullest disks and the temperature, each with
// its own "needs you" line (the same limits the graphs use). fill is 0-100 or null (unknown).
export const BAR_HOT = Object.freeze({cpu: 90, ram: 90, disk: DISK_ALERT, temp: 80});
export function statBars(host, fallback = null) {
  const num = value => Number.isFinite(value) ? value : null;
  const clamp = value => value === null ? null : Math.min(100, Math.max(0, value));
  const pctText = value => value === null ? '—' : `${Math.round(value)}%`;
  const bar = (name, role, value, fill = value, text = pctText(value)) => ({name, role, fill: clamp(fill), text, hot: value !== null && value > BAR_HOT[role]});   // above the limit, as in the graphs
  if (!host && !fallback) return [];
  const data = host || fallback;
  const rows = [bar('CPU', 'cpu', num(data.cpu_percent)), bar('RAM', 'ram', num(data.memory_used_percent))];
  const disks = (Array.isArray(data.disks) ? data.disks : []).filter(disk => Number.isFinite(disk?.used_percent));
  if (disks.length) {
    for (const disk of [...disks].sort((a, b) => b.used_percent - a.used_percent).slice(0, 2)) {
      rows.push(bar(disk.mount === '/' || disks.length === 1 ? 'Disk' : String(disk.mount).split('/').pop().slice(0, 8) || 'Disk', 'disk', disk.used_percent));
    }
  } else rows.push(bar('Disk', 'disk', num(data.disk_used_percent)));
  const temp = num(data.temperature_c);
  if (temp !== null || host) rows.push(bar('Temp', 'temp', temp, temp === null ? null : (temp - 20) / 80 * 100, temp === null ? '—' : `${Math.round(temp)}°`));
  return rows;
}
