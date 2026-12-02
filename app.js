import {STATES, ATTENTION, stateName, titleCase, relativeTime, fullTime, duration, bytes, timestamp, deriveSnapshot, validateSnapshot, matchesCheck, valueText, playerText, confirmText, MACHINES, PARTS, partDepth, statBars, machineLook, countsLine, syncing, backupNights, wakeNights, wakeText, copyAgeLook, taskOption, taskSpec, machineName, hotDisks, DISK_ALERT, series, sparkPath} from './state.js';
import {importWakeKey, storedKey, saveKey, forgetKey, sendRelay, WAKE_TARGETS} from './wake.js';

const $ = id => document.getElementById(id);
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = String(text); return node; };
const put = (parent, ...children) => { for (const child of children.flat()) if (child) parent.append(child); return parent; };
const badge = (state, label) => { const node = el('span', 'badge', label || titleCase(stateName(state))); node.dataset.state = stateName(state); return node; };
// Separate facts on one line, held apart by space alone.
const spread = (tag, className, items) => put(el(tag, `${className} spread`), items.filter(Boolean).map(item => el('span', '', `${item} `)));
const empty = text => el('p', 'empty-state', text);
const checkTarget = check => `check-${check.id}`;
const checkLink = (check, label = 'Details') => { const a = el('a', 'check-link', label); a.href = `#${encodeURIComponent(checkTarget(check))}`; a.dataset.focusKey = `link-${check.id}-${label}`; return a; };
const observedTime = (value, now) => { const time = el('time', '', relativeTime(value, now)); if (Number.isFinite(timestamp(value))) time.dateTime = value; time.title = fullTime(value); return time; };
const safeEntries = value => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).slice(0, 80) : [];
const listOf = value => Array.isArray(value) ? value.filter(item => item && typeof item === 'object').slice(0, 100) : [];
const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const pct = value => isNumber(value) ? `${Math.round(value)}%` : '—';
const setVar = (node, name, value) => node.style?.setProperty(name, value);
const setToolState = (id, check) => { const node = $(id); const state = check?.display_state || 'unknown'; node.dataset.state = stateName(state); node.textContent = titleCase(state); };
const lightFor = look => { const node = el('span', `light ${look}`); node.setAttribute('aria-hidden', 'true'); return node; };
const lookOf = state => ({online: 'on', stopped: 'off', offline: 'off', disabled: 'off', stale: 'unknown', untested: 'unknown', unknown: 'unknown'})[stateName(state)] || 'warn';
const clock = at => new Date(at).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota'});
let snapshot = null;
let receivedAt = 0;
let feedError = '';
let request = null;
let lastAnnouncement = '';
let isMounted = true;
let loadedVersion = null;
let reloading = false;
let unreachable = false;
let fromSaved = false;
let wakeKey = null; // this device's wake-only key (see "Wake through Spark" below)
// The last good report is kept on this device so the page can show it while Ark sleeps.
const SAVED_KEY = 'ark-last-snapshot';
function saveSnapshot(body, at) {
  try { window.localStorage.setItem(SAVED_KEY, JSON.stringify({at, body})); } catch { /* storage full or blocked: the live view still works */ }
}
function loadSaved() {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    if (!raw) return;
    const {at, body} = JSON.parse(raw);
    if (!Number.isFinite(at) || typeof body !== 'string') return;
    snapshot = validateSnapshot(JSON.parse(body)); receivedAt = at; fromSaved = true;
  } catch { snapshot = null; receivedAt = 0; fromSaved = false; }
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const button = (text, className, key, onClick) => { const node = el('button', className, text); node.type = 'button'; node.dataset.focusKey = key; node.addEventListener('click', onClick); return node; };
const current = () => deriveSnapshot(snapshot, Date.now(), receivedAt);
const latestEvidence = check => check?.source_time || check?.last_success;
const find = (view, test) => view.checks.find(typeof test === 'string' ? check => check.kind === test : test);

// Replaces a container's children and puts keyboard focus back on the same control.
function swap(parent, children) {
  if (!parent) return;
  const active = parent.contains(document.activeElement) ? document.activeElement?.dataset.focusKey : null;
  parent.replaceChildren(...[children].flat().filter(Boolean));
  if (active) [...parent.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === active)?.focus({preventScroll: true});
}
const replaceContent = (id, children) => swap($(id), children);
function say(message) { $('announcer').textContent = message; }

function dataList(entries, className = 'data-list') {
  const list = el('dl', className);
  for (const [key, value] of entries) put(list, el('dt', '', key), el('dd', '', value));
  return list;
}
function dataTree(data, depth = 0) {
  const fragment = document.createDocumentFragment();
  const scalar = [];
  for (const [key, value] of safeEntries(data)) {
    if (value && typeof value === 'object') {
      const group = el('details', 'data-group');
      put(group, el('summary', '', `${titleCase(key)}${Array.isArray(value) ? ` (${value.length})` : ''}`));
      if (depth >= 4) put(group, el('p', 'note', 'Further nesting is not shown here.'));
      else if (Array.isArray(value)) value.slice(0, 100).forEach((item, index) => put(group, item && typeof item === 'object' ? dataTree({[item.id || item.name || `Item ${index + 1}`]: item}, depth + 1) : el('p', 'note', valueText(item))));
      else put(group, dataTree(value, depth + 1));
      put(fragment, group);
    } else scalar.push([titleCase(key), valueText(value, key)]);
  }
  if (scalar.length) fragment.prepend(dataList(scalar));
  return fragment;
}
const checked = (check, now) => put(el('p', 'note checked spread'), put(el('span'), el('span', '', 'Checked '), observedTime(check.checked_at, now)), checkLink(check));

// ---- Views: the sidebar shows one section at a time; the address keeps it (#machines). ----
const VIEWS = ['overview', 'machines', 'storage', 'services', 'checks', 'activity'];
const OLD = {devices: 'overview', tools: 'services', diagnostics: 'checks', monitoring: 'services'};
let shown = '';
let enterTimer = 0;
function showView(name) {
  if (shown !== name) {
    const node = $(name);
    if (node) { node.dataset.enter = ''; clearTimeout(enterTimer); enterTimer = setTimeout(() => { delete node.dataset.enter; }, 2400); }
  }
  shown = name;
  for (const view of VIEWS) { const node = $(view); if (node) node.hidden = view !== name; }
  for (const link of document.querySelectorAll('a.nav-link')) {
    if (link.getAttribute?.('href') === `#${name}` || link.href === `#${name}`) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
}
// A panel link can arrive before the first snapshot has drawn the panels; reveal it once they exist.
let pendingPanel = '';
function revealPanel() {
  const panel = pendingPanel && $(pendingPanel);
  if (!panel) return;
  pendingPanel = '';
  panel.scrollIntoView?.({block: 'start'});
  panel.focus?.({preventScroll: true});
}
function route() {
  let id = ''; try { id = decodeURIComponent(window.location.hash.slice(1)); } catch {}
  if (id.startsWith('check-')) { showView('checks'); revealCheck(id); return; }
  if (id.startsWith('panel-')) { showView('machines'); pendingPanel = id; revealPanel(); return; }
  if (id === 'minecraft-diagnosis') {
    showView('services');
    const diagnosis = $(id);
    if (diagnosis) {
      diagnosis.open = true;
      diagnosis.scrollIntoView({block: 'nearest'});
      diagnosis.querySelector('summary')?.focus({preventScroll: true});
    }
    return;
  }
  const view = VIEWS.includes(id) ? id : OLD[id] || (shown || 'overview');
  if (view !== shown) { showView(view); window.scrollTo?.(0, 0); window.requestAnimationFrame?.(() => window.scrollTo?.(0, 0)); }
}

// ---- Tasks. One flow for every button: (confirm) → running → done or failed, shown in place. ----
// jobs: name -> {phase: confirm|running|done|unconfirmed|failed, message, detail[], question, finished}
const jobs = new Map();
const taskLog = [];
const oppositeSleepTask = name => {
  const [host, action] = name.split('.');
  if (action === 'keep-awake') return `${host}.allow-sleep`;
  if (action === 'allow-sleep') return `${host}.keep-awake`;
  return null;
};
const EXPECT = {online: 'is on', offline: 'is off', stopped: 'is stopped'};
function confirmedText(spec, state) {
  if (spec.check === 'minecraft') return `Minecraft is ${state === 'online' ? 'running' : 'stopped'}`;
  return `${machineName(spec.check)} ${EXPECT[state] || titleCase(state)}`;
}
// A paired device wakes Atlas or Powerstation itself, straight to Spark like Wake Ark,
// when Ark has no wake helper for it. Works from a saved report while Ark sleeps too.
function browserWake(name, view) {
  const [host, verb] = name.split('.');
  if (verb !== 'wake' || !wakeKey || !WAKE_TARGETS.includes(host) || snapshot?.controls?.includes(name)) return null;
  const spec = taskSpec(name);
  if (!spec) return null;
  const who = machineName(host), state = view.checks.find(check => check.id === host)?.display_state;
  if (!spec.allowed.includes(state)) return {name, spec, label: spec.label, ready: false, reason: spec.needs(who)};
  return {name, spec, label: spec.label, ready: true, browser: true, working: `Asking Spark to wake ${who}…`};
}
function optionFor(name, view) {
  const viaBrowser = browserWake(name, view);
  if (viaBrowser) return viaBrowser;
  const option = taskOption(name, snapshot?.controls, view.checks);
  if (option?.ready && jobs.get(oppositeSleepTask(name))?.phase === 'running') {
    return {...option, ready: false, reason: 'Sleep policy is being updated'};
  }
  // Tasks run on Ark, so none can start while this page shows a saved report.
  if (option?.ready && (unreachable || fromSaved)) return {...option, ready: false, reason: 'Needs Ark awake'};
  if (option?.ready && ['updates-install', 'cancel-update-reboot'].includes(name.split('.')[1])) {
    const report = hostOf(view, option.spec.host);
    const capability = name.endsWith('.updates-install') ? 'updates-maintenance' : 'cancel-update-reboot';
    if (report?.display_state !== 'online' || !report.data?.tasks?.includes(capability)) {
      return {...option, ready: false, reason: `Maintenance setup required on ${machineName(option.spec.host)}`};
    }
    if (capability === 'updates-maintenance' && report.data?.updates?.reboot_at) {
      return {...option, ready: false, reason: 'Automatic restart pending'};
    }
  }
  if (option?.ready && name === 'atlas.minecraft-start' && find(view, check => check.id === 'atlas')?.display_state !== 'online') {
    return {...option, ready: false, reason: 'Needs Atlas on'};
  }
  if (option?.ready && /minecraft[.-]stop$/.test(name)) option.confirm = confirmText('stop', find(view, 'minecraft')?.data);
  return option;
}
const maintenanceStages = new Map([
  ['snapshot', 'Creating a system snapshot…'],
  ['packages', 'Installing system packages…'],
  ['aur', 'Handling AUR packages…'],
  ['flatpak', 'Updating Flatpak apps…'],
  ['firmware', 'Checking firmware updates…'],
  ['cleanup', 'Checking configuration files and cleaning the package cache…'],
  ['services', 'Checking services and whether a restart is needed…'],
]);
// A task control. compact: for cards, where the reason sits in the tooltip.
function taskNode(name, view, {label, compact = false} = {}) {
  const option = optionFor(name, view);
  if (!option) return null;
  const job = jobs.get(name);
  const box = el('div', `task${compact ? ' compact' : ''}`);
  const text = label || option.label;
  if (job?.phase === 'confirm') {
    box.classList?.add('asking');
    return put(box, el('p', 'control-warning', job.question), put(el('div', 'control-actions'),
      button(`Confirm ${text.toLowerCase()}`, `btn control-button control-confirm ${option.spec.danger ? 'danger' : 'primary'}`, `confirm-${name}`, () => runTask(name)),
      button('Cancel', 'btn control-cancel', `cancel-${name}`, () => { jobs.delete(name); render(); })));
  }
  const updateHost = name.endsWith('.updates-install') ? hostOf(view, option.spec.host) : null;
  const stage = !fromSaved && !unreachable && updateHost?.display_state === 'online'
    ? maintenanceStages.get(updateHost.data?.updates?.stage) : null;
  if (job?.phase === 'running' || (!job && stage)) {
    const busy = button(text, 'btn control-button working', `act-${name}`, () => {});
    busy.disabled = true; busy.setAttribute('aria-busy', 'true');
    const seconds = job ? Math.max(0, Math.round((Date.now() - job.started) / 1000)) : 0;
    return put(box, put(el('div', 'task-row'), busy, el('span', 'task-note', `${stage || job.message}${seconds >= 5 ? ` ${duration(seconds)}` : ''}`)), el('span', 'progress'));
  }
  const go = button(text, 'btn control-button', `act-${name}`, () => {
    if (option.confirm) { jobs.set(name, {phase: 'confirm', question: option.confirm}); render(); } else runTask(name);
  });
  const row = put(el('div', 'task-row'), go);
  if (!option.ready) { go.disabled = true; go.title = option.reason; go.dataset.reason = option.setup === false ? 'setup' : 'state'; if (!compact) put(row, el('span', 'task-note', option.reason)); }
  put(box, row);
  if (job && Date.now() - job.finished < 180_000) {
    put(box, el('p', `task-result${job.phase !== 'done' ? ' problem' : ''}`, job.message));
    if (job.detail?.length) put(box, put(el('ul', 'task-detail'), job.detail.map(line => el('li', '', line))));
  }
  const force = forceNode(name, job, view);
  if (force) put(box, force);
  return box;
}
// After Sleep is refused as busy, the reasons are listed above; only then is Force sleep offered.
// It stays while its own job runs or reports, even after the refused Sleep's result has expired.
const refusedAsBusy = job => job?.phase === 'failed' && Date.now() - job.finished < 180_000 && /^Not going to sleep: busy/.test(job.detail?.[0] || '');
function forceNode(name, job, view) {
  const [host, verb] = name.split('.');
  if (verb !== 'sleep') return null;
  const forceName = `${host}.sleep-force`, forceJob = jobs.get(forceName);
  const forceActive = forceJob && (['confirm', 'running'].includes(forceJob.phase) || Date.now() - forceJob.finished < 180_000);
  if (!refusedAsBusy(job) && !forceActive) return null;
  if (!snapshot?.controls?.includes(forceName)) return null;
  return taskNode(forceName, view);
}
const taskGroup = (title, names, view) => {
  const nodes = names.map(name => taskNode(name, view)).filter(Boolean);
  return nodes.length ? put(el('div', 'task-group'), el('span', 'label', title), put(el('div', 'task-list'), nodes)) : null;
};

function finish(name, phase, message, detail = []) {
  const job = jobs.get(name) || {};
  Object.assign(job, {phase, message, detail: Array.isArray(detail) ? detail.filter(line => typeof line === 'string').slice(0, 6).map(line => line.slice(0, 160)) : [], finished: Date.now()});
  jobs.set(name, job);
  taskLog.unshift({at: Date.now(), name, label: job.label, who: job.who, phase, message});
  taskLog.length = Math.min(taskLog.length, 30);
  say(message); render();
}

async function runTask(name) {
  const option = optionFor(name, current());
  const previous = jobs.get(name);
  if (previous?.phase === 'running') return;
  if (!option?.ready) { jobs.delete(name); render(); return; }
  const {spec} = option;
  const [target, verb] = name.split('.');
  const job = {phase: 'running', message: option.working, detail: [], started: Date.now(), label: option.label, who: machineName(spec.host || target)};
  jobs.delete(oppositeSleepTask(name));
  jobs.set(name, job); say(job.message); render();
  try {
    let result;
    if (option.browser) {
      const reply = await sendRelay(wakeKey, {c: 'wake', t: target, d: 0}, text => { job.message = text; say(text); render(); });
      if (reply?.queued !== target) throw new Error(`Spark did not confirm the ${job.who} wake.`);
      result = {state: 'succeeded', detail: []};
    } else {
      const headers = {'Accept': 'application/json', 'X-Ark-Action': '1'};
      const response = await fetch(`/api/v1/actions/${target}/${verb}`, {method: 'POST', credentials: 'same-origin', cache: 'no-store', headers});
      const body = await response.json().catch(() => null);
      if (response.status !== 202 || typeof body?.action?.id !== 'string') throw new Error(body?.error?.message || 'Ark refused the request.');
      result = body.action;
    }
    if (name.endsWith('.wake') && result.state === 'running') {
      job.message = 'Request accepted. Waiting for Spark…';
      say(job.message); render();
    }
    for (let i = 0; i < 1_850 && result.state === 'running'; i++) {
      await wait(2_000);
      const poll = await fetch(`/api/v1/actions/${result.id}`, {credentials: 'same-origin', cache: 'no-store', headers: {'Accept': 'application/json'}});
      const next = await poll.json().catch(() => null);
      if (!poll.ok || !next?.action) throw new Error('The task status could not be read.');
      result = next.action;
    }
    if (result.state !== 'succeeded') throw Object.assign(new Error(result.state === 'timed_out' ? 'The task ran out of time.' : result.message || 'The task failed.'), {detail: result.detail});
    if (!spec.expect) { finish(name, 'done', result.message || 'Done.', result.detail); await wait(3_000); await refresh(); return; }
    job.message = name.endsWith('.wake') ? `Spark sent the wake. Waiting for ${job.who} to answer…` : 'Sent. Waiting for the next check to confirm…';
    job.detail = result.detail || [];
    say(job.message); render();
    const state = () => current().checks.find(check => check.id === spec.check)?.display_state;
    for (let i = 0; i < spec.wait; i++) { await refresh(); if (state() === spec.expect) break; await wait(5_000); }
    const confirmed = state() === spec.expect;
    finish(name, confirmed ? 'done' : 'unconfirmed', confirmed ? `Confirmed: ${confirmedText(spec, spec.expect)}.`
      : name.endsWith('.wake') ? `Spark sent the wake. ${job.who} has not answered yet.`
      : 'The command finished. The checks have not confirmed it yet.', result.detail);
  } catch (error) {
    finish(name, 'failed', String(error.message || 'The task failed.').slice(0, 200), error.detail);
  }
}

// ---- Machine cards (Overview). Built once per machine and updated in place, so a card that
// is turned over stays turned over and its animations keep running across re-renders. ----
const ICONS = {
  ark: '<rect class="level" x="19" y="45.6" width="42" height="25.4"/><rect x="18" y="8" width="44" height="64" rx="3"/><path d="M26 20h28M26 30h28"/><circle cx="40" cy="52" r="8"/><circle class="led" cx="55" cy="65" r="1.8"/>',
  atlas: '<rect x="10" y="16" width="60" height="48" rx="3"/><path d="M18 28h44M18 38h44"/><circle cx="40" cy="52" r="6"/><circle class="led" cx="63" cy="58" r="1.8"/>',
  desk: '<rect x="12" y="16" width="56" height="40" rx="3"/><path d="M30 70h20M40 56v14"/><circle class="led" cx="62" cy="51" r="1.8"/>',
  laptop: '<rect x="18" y="20" width="44" height="32" rx="3"/><path d="M8 60h64l-6 6H14z"/><circle class="led" cx="56" cy="47" r="1.8"/>',
  spark: '<rect x="16" y="22" width="48" height="36" rx="3"/><path d="M24 22v-8M34 22v-8M46 22v-8M56 22v-8M24 58v8M34 58v8M46 58v8M56 58v8"/><rect x="30" y="32" width="20" height="16" rx="2"/><circle class="led" cx="57" cy="29" r="1.8"/>',
  phone: '<rect x="26" y="8" width="28" height="64" rx="5"/><path d="M36 15h8"/><circle cx="40" cy="64" r="2.5"/><circle class="led" cx="47" cy="15" r="1.4"/>'
};
const cards = new Map();

function svg(className, viewBox, inner) { const node = el('span', className); node.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${inner}</svg>`; return node; }

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const area = el('textarea', 'sr-only'); area.value = text; area.setAttribute('readonly', ''); document.body.append(area);
    area.select(); const ok = document.execCommand('copy'); area.remove(); return ok;
  } catch { return false; }
}

function buildCard(machine, index) {
  const card = el('div', 'machine'); card.id = `machine-${machine.id}`;
  card.dataset.open = 'false'; card.dataset.state = 'unknown';
  const flip = el('div', 'flip');
  const front = el('div', 'face front');
  const icon = svg('icon', '0 0 80 80', ICONS[machine.icon] || ICONS.ark);
  const orbit = put(el('span', 'orbit'), el('i'), el('i'));
  put(icon, orbit, ...[0, 1.5, 3].map(d => { const z = el('span', 'z', 'z'); setVar(z, '--d', `${d}s`); return z; }),
    ...[[44, 0, 0, 12], [54, 14, 1.2, 10], [48, 30, 2.4, 13]].map(([x, y, d, s]) => { const q = el('span', 'q', '?'); setVar(q, '--x', `${x}px`); setVar(q, '--y', `${y}px`); setVar(q, '--d', `${d}s`); setVar(q, '--s', `${s}px`); return q; }));
  icon.setAttribute('aria-hidden', 'true');   // the z's, ?'s and orbit are drawing, not text
  const signal = el('span', 'signal');
  const stateLabel = el('span', 'label state-label');
  const toggle = open => { card.dataset.open = String(open); backBtn.setAttribute('aria-expanded', String(open)); if (open) backBtn.focus?.({preventScroll: true}); };
  // Details goes to this machine's panel in Machines (owner request 2026-11-30); the card still turns on a click elsewhere.
  const openBtn = el('a', 'more', 'Details'); openBtn.href = `#panel-${machine.id}`; openBtn.dataset.focusKey = `open-${machine.id}`;
  openBtn.setAttribute('aria-label', `${machine.name} details in Machines`);
  const backBtn = button('Back', 'more', `back-${machine.id}`, () => toggle(false));
  backBtn.setAttribute('aria-expanded', 'false'); backBtn.setAttribute('aria-label', `Back to ${machine.name}`);
  const actions = el('div', 'actions');
  if (machine.ssh) {
    const command = `ssh ${machine.ssh}`;
    // The visible label stays short so every card's buttons fit on one row; the full command is in the tooltip and spoken name.
    const copy = button('Copy ssh', 'btn small copy', `copy-${machine.id}`, async () => {
      const ok = await copyText(command);
      copy.textContent = ok ? 'Copied' : 'Copy failed'; say(ok ? `Copied: ${command}` : `Could not copy. The command is: ${command}`);
      setTimeout(() => { copy.textContent = 'Copy ssh'; }, 1600);
    });
    copy.title = `Copies "${command}"`; copy.setAttribute('aria-label', `Copy ${command}`);
    const link = el('a', 'ssh-link', 'ssh://'); link.href = `ssh://${machine.ssh}`; link.title = `Open ${machine.name} in your SSH app`;
    put(actions, copy, link);
  }
  put(actions, openBtn);
  const stats = el('p', 'card-stats spread');
  const alert = el('p', 'card-alert problem'); alert.hidden = true;
  const task = el('div', 'card-task');
  put(front, put(el('div', 'card-top'), icon, put(el('div', 'card-name'), el('h3', '', machine.name), put(el('div', 'state'), signal, stateLabel))), stats, alert, task, actions);

  // The back is the machine's entry (web template rule 6): number, type tags, the machine taken
  // apart into its own parts, stat bars and one line on its role. The parts lift after the turn.
  const back = el('div', 'face back');
  const types = put(el('span', 'types'), machine.types.map(type => el('span', 'type', type)));
  const layout = PARTS[machine.id] || PARTS.ark;
  const depth = partDepth(layout);
  const parts = layout.map(([l, t, w, h, z, shape, role], i) => {
    const part = el('span', `shape${shape ? ` ${shape}` : ''}`);
    if (role) part.dataset.role = role;
    if (shape) part.dataset.shape = shape;
    for (const [key, value] of Object.entries({l: `${l}px`, t: `${t}px`, w: `${w}px`, h: `${h}px`, z: `${z}px`, ...depth[i]})) setVar(part, `--${key}`, String(value));
    return part;
  });
  const scene = put(el('div', 'scene'), put(el('div', 'stage parts'), parts));
  scene.setAttribute('aria-hidden', 'true');
  const facts = el('dl', 'facts');
  const bars = el('div', 'bars');
  const said = el('p', 'said');
  const more = el('a', 'panel-link', 'All tasks'); more.href = `#panel-${machine.id}`;
  const links = put(el('div', 'actions'), more, backBtn);
  put(back, put(el('div', 'dex'), el('span', 'label', `#${String(index + 1).padStart(2, '0')}`), el('h4', '', machine.name), types),
    put(el('div', 'split'), scene, bars), el('p', 'flavor', machine.role), said, facts, links);
  put(card, put(flip, front, back));
  // The whole card turns on a pointer click; buttons and links keep their own job.
  card.addEventListener('click', event => { if (!event?.target?.closest?.('button, a')) toggle(card.dataset.open !== 'true'); });
  return {card, orbit, signal, stateLabel, stats, alert, task, facts, bars, parts, said, links, look: ''};
}

const hostOf = (view, id) => view.checks.find(check => check.id === `host-${id}`);
const hostData = (view, id) => { const host = hostOf(view, id); return host && ['online', 'stale'].includes(host.display_state) ? host.data || {} : null; };

function machineFacts(machine, check, view, now) {
  const rows = [];
  const d = check?.data || {};
  const host = hostData(view, machine.id);
  if (machine.id === 'spark') {
    const spark = find(view, 'spark')?.data || {};
    rows.push(['Firmware', spark.version || '—'], ['Relay', spark.relay_ok === true ? 'OK' : spark.relay_ok === false ? 'Failing' : '—']);
  } else if (machine.id !== 'ark') {
    rows.push(['Tailscale', d.tailscale_online === true ? 'Online' : d.tailscale_online === false ? 'Offline' : 'Unknown']);
    if (machine.plan !== 'roams') rows.push(['SSH', d.ssh_reachable === true ? 'Answers' : d.ssh_reachable === false ? 'No answer' : 'Unknown']);
  }
  if (host) {
    rows.push(['Up', isNumber(host.uptime_s) ? duration(host.uptime_s) : '—']);
    if (isNumber(host.updates?.pending)) rows.push(['Updates', `${host.updates.pending} pending`]);
  }
  if (machine.id === 'atlas') {
    const mc = find(view, 'minecraft');
    if (mc) rows.push(['Minecraft', mc.display_state === 'online' ? `Running${playerText(mc.data) ? `, ${playerText(mc.data)} players` : ''}` : titleCase(mc.display_state)]);
  }
  if (check) rows.push(['Last answer', relativeTime(check.last_success, now)]);
  return rows;
}

// The back's stat bars: the machine's own report; Ark without one uses Netdata and its own check;
// a machine that reports when on shows dashed unknown bars while it is off.
function machineBars(machine, view) {
  const host = hostData(view, machine.id);
  if (host) return statBars(host);
  if (machine.id === 'ark') return statBars(null, {cpu_percent: find(view, 'netdata')?.data?.cpu_percent, ...find(view, 'ark')?.data});
  return AGENT_HOSTS[machine.id] ? statBars(null, {}) : [];
}

// The one task a card offers: wake it when it is off, put it to sleep when it is on.
// Decided from the machine's own check, not the card colour: an amber card can be on (a full disk) or unreachable.
function primaryTask(machine, check) {
  const state = check?.display_state;
  if (['offline', 'unreachable'].includes(state) && AGENT_HOSTS[machine.id]?.includes('wake')) return `${machine.id}.wake`;
  if (state === 'online' && AGENT_HOSTS[machine.id]?.includes('sleep')) return `${machine.id}.sleep`;
  return null;
}
// Power tasks that can apply to the machine as it is now: Wake when it is off, the rest when it is on.
const powerFits = (verb, check) => verb === 'wake' ? check?.display_state !== 'online' : check?.display_state !== 'offline' || !AGENT_HOSTS[check?.id]?.includes('wake');
const shortTime = value => { const t = timestamp(value); return Number.isFinite(t) ? new Date(t).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}) : '—'; };

function cardStats(machine, view, check) {
  const host = hostData(view, machine.id);
  if (host) return [`CPU ${pct(host.cpu_percent)}`, `RAM ${pct(host.memory_used_percent)}`, isNumber(host.temperature_c) ? `${Math.round(host.temperature_c)}°C` : ''];
  if (machine.id === 'ark') { const ark = find(view, 'ark')?.data || {}; return [`RAM ${pct(ark.memory_used_percent)}`, `Disk ${pct(ark.disk_used_percent)}`]; }
  if (machine.id === 'spark') { const spark = find(view, 'spark'); return spark?.data?.version ? [`Firmware ${spark.data.version}`] : []; }
  const d = check?.data || {};
  return [d.tailscale_online === true ? 'Tailscale online' : d.tailscale_online === false ? 'Tailscale offline' : '', machine.plan !== 'roams' && d.ssh_reachable === true ? 'SSH answers' : ''];
}

function renderMachines(view, now) {
  const present = MACHINES.filter(machine => machine.id === 'ark' || view.checks.some(check => check.id === machine.id));
  const host = $('device-cards');
  if (!cards.size) host.replaceChildren();
  const groups = [];
  const sync = find(view, 'syncthing');
  present.forEach((machine, index) => {
    if (!cards.has(machine.id)) { const built = buildCard(machine, index); cards.set(machine.id, built); host.append(built.card); }
    const ref = cards.get(machine.id);
    const check = view.checks.find(item => item.id === machine.id);
    const look = {...machineLook(machine, check, now)};
    const hot = look.look === 'on' ? hotDisks(hostData(view, machine.id)) : [];
    if (hot.length) Object.assign(look, {look: 'warn', label: 'On, disk almost full', group: 'needs'});
    groups.push(look.group);
    let label = look.label;
    const busy = machine.id === 'ark' && look.look === 'on' && syncing(sync);
    if (busy) label = 'On, syncing';
    if (busy) ref.card.dataset.sync = ''; else delete ref.card.dataset.sync;
    if (ref.card.dataset.state !== look.look) ref.card.dataset.state = look.look;
    ref.stateLabel.textContent = label;
    if (ref.look !== look.look) {
      ref.signal.replaceChildren(look.look === 'stale' ? svg('clock-wrap', '0 0 20 20', '<circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/>') : lightFor(look.look));
      ref.look = look.look;
    }
    ref.stats.replaceChildren(...spread('p', '', cardStats(machine, view, check)).children);
    ref.alert.textContent = hot.map(disk => `${disk.mount} is ${Math.round(disk.used_percent)}% full`).join(', ');
    ref.alert.hidden = !hot.length;
    const wake = `${machine.id}.wake`;
    const wakeJob = jobs.get(wake);
    const task = wakeJob?.phase === 'running' ? wake : primaryTask(machine, check);
    swap(ref.task, task ? taskNode(task, view, {compact: true, label: task.endsWith('.wake') ? `Wake ${machine.name}` : undefined}) : null);
    if (task !== wake && wakeJob?.finished && now - wakeJob.finished < 180_000) {
      put(ref.task, el('p', `task-result${wakeJob.phase !== 'done' ? ' problem' : ''}`, wakeJob.message));
    }
    ref.facts.replaceChildren(...dataList(machineFacts(machine, check, view, now), 'facts').children);
    const rows = machineBars(machine, view);
    ref.bars.replaceChildren(...rows.flatMap(row => {
      const bar = el('span', `bar${row.fill === null ? ' unk' : row.hot ? ' hot' : ''}`); const fill = el('i'); setVar(fill, '--v', `${row.fill ?? 0}%`);
      return [el('span', 'label', row.name), put(bar, fill), el('b', row.hot ? 'warn' : '', row.text)];
    }));
    ref.bars.hidden = !rows.length;
    // a part turns amber with its bar: the drives with a full disk, the cooler when it runs hot
    const hotRoles = new Set(rows.filter(row => row.hot).map(row => row.role));
    for (const part of ref.parts) {
      const name = `shape${part.dataset.shape ? ` ${part.dataset.shape}` : ''}${hotRoles.has(part.dataset.role) ? ' hot' : ''}`;
      if (part.className !== name) part.className = name;
    }
    if (machine.id === 'ark') {
      const disks = hostData(view, 'ark')?.disks;
      const disk = Array.isArray(disks) ? disks.find(item => item?.mount === '/srv/backups')?.used_percent ?? disks[0]?.used_percent : find(view, 'ark')?.data?.disk_used_percent;
      setVar(ref.card, '--fill', isNumber(disk) ? (Math.min(100, Math.max(0, disk)) / 100).toFixed(2) : '0');
    }
    ref.said.textContent = check?.summary || '';
  });
  return groups;
}

// ---- Graphs: one hour of CPU, memory and temperature, drawn as SVG paths. Hovering one
// shows the reading under the pointer; the position survives the re-render. ----
const GRAPHS = [
  {key: 'cpu', label: 'CPU', unit: '%', min: 0, max: 100, hot: 90},
  {key: 'memory', label: 'Memory', unit: '%', min: 0, max: 100, hot: 90},
  {key: 'temperature', label: 'Temperature', unit: '°C', min: 20, max: 100, hot: 80}
];
const hover = new Map();
function graph(id, spec, history) {
  const points = series(history, spec.key);
  const values = points.filter(([, value]) => value !== null);
  const last = values.at(-1)?.[1];
  const hot = isNumber(last) && last > spec.hot;
  const box = el('div', `graph${hot ? ' hot' : ''}`);
  const value = el('b', 'graph-value', isNumber(last) ? `${Math.round(last)}${spec.unit}` : '—');
  const head = put(el('div', 'graph-head'), el('span', 'label', spec.label), value);
  if (values.length < 2) return put(box, head, el('p', 'note', 'Not enough samples yet.'));
  const W = 240, H = 56;
  const line = sparkPath(points, W, H, spec.min, spec.max);
  const area = line ? `${line}L${W} ${H}L0 ${H}Z` : '';
  const plot = svg('plot', `0 0 ${W} ${H}`, `<path class="grid" d="M0 ${H / 2}H${W}" vector-effect="non-scaling-stroke"/><path class="area" d="${area}"/><path class="line" d="${line}" vector-effect="non-scaling-stroke"/>`);
  plot.setAttribute('preserveAspectRatio', 'none');
  plot.querySelector?.('svg')?.setAttribute('preserveAspectRatio', 'none');
  const cursor = el('span', 'cursor'); cursor.hidden = true;
  const key = `${id}-${spec.key}`;
  const show = fraction => {
    if (fraction === null) { cursor.hidden = true; hover.delete(key); value.textContent = isNumber(last) ? `${Math.round(last)}${spec.unit}` : '—'; head.classList?.remove('reading'); return; }
    hover.set(key, fraction);
    const t0 = points[0][0], t1 = points.at(-1)[0], at = t0 + fraction * (t1 - t0);
    const near = values.reduce((best, p) => Math.abs(p[0] - at) < Math.abs(best[0] - at) ? p : best, values[0]);
    setVar(cursor, '--x', `${((near[0] - t0) / Math.max(1, t1 - t0) * 100).toFixed(2)}%`);
    cursor.hidden = false; head.classList?.add('reading');
    value.textContent = `${Math.round(near[1])}${spec.unit} at ${clock(near[0])}`;
  };
  plot.addEventListener('pointermove', event => { const r = plot.getBoundingClientRect?.(); if (r?.width) show(Math.min(1, Math.max(0, (event.clientX - r.left) / r.width))); });
  plot.addEventListener('pointerleave', () => show(null));
  put(plot, cursor);
  put(box, head, plot, put(el('div', 'graph-axis label'), el('span', '', '1h ago'), el('span', '', 'Now')));
  if (hover.has(key)) show(hover.get(key));
  return box;
}

function diskRows(disks, stale) {
  return put(el('div', 'bars disks'), listOf(disks).slice(0, 8).flatMap(disk => {
    const value = disk.used_percent, warn = isNumber(value) && value > DISK_ALERT;
    const bar = el('span', `bar${!isNumber(value) ? ' unk' : warn ? ' hot' : ''}`); const fill = el('i'); setVar(fill, '--v', `${isNumber(value) ? Math.min(100, Math.max(0, value)) : 0}%`);
    return [el('span', 'label', String(disk.mount || '?').slice(0, 24)), put(bar, fill), el('b', warn ? 'warn' : '', pct(value)), put(el('span', 'disk-free'), el('span', '', isNumber(disk.free_bytes) ? `${bytes(disk.free_bytes)} free` : 'Free space unknown'),
      !stale && isNumber(disk.used_change_7d_bytes) ? el('span', 'note disk-growth', disk.used_change_7d_bytes === 0 ? 'No change in 7d' :
        `${disk.used_change_7d_bytes > 0 ? '+' : '−'}${bytes(Math.abs(disk.used_change_7d_bytes))} used in 7d`) : null)];
  }));
}

function idleLine(idle, now) {
  if (!idle || typeof idle !== 'object') return null;
  const how = idle.action === 'poweroff' ? 'Powers off when idle' : idle.action === 'suspend' ? 'Sleeps when idle' : 'Idle action unknown';
  const parts = [idle.mode === 'enforce' ? how : idle.mode === 'observe' ? `${how} (watch only)` : 'Automatic sleep is off'];
  const until = timestamp(idle.inhibit_until);
  if (Number.isFinite(until) && until > now) parts.push(`kept awake until ${clock(until)} Bogotá`);
  const reasons = Array.isArray(idle.reasons) ? idle.reasons.filter(reason => typeof reason === 'string').slice(0, 4) : [];
  if (reasons.length) parts.push(`busy: ${reasons.join(', ')}`);
  else if (idle.awake_since) parts.push(`awake ${relativeTime(idle.awake_since, now).replace(' ago', '')}`);
  return el('p', 'panel-line', parts.join(', '));
}

function updatesLine(updates, now) {
  if (!updates || typeof updates !== 'object') return null;
  const pending = isNumber(updates.pending) ? `${updates.pending} update${updates.pending === 1 ? '' : 's'} pending` : 'Updates unknown';
  return el('p', `panel-line${updates.pending > 25 ? ' problem' : ''}`, [pending, updates.checked_at ? `checked ${relativeTime(updates.checked_at, now)}` : '', updates.last_upgrade_at ? `last upgrade ${relativeTime(updates.last_upgrade_at, now)}` : ''].filter(Boolean).join(', '));
}

const HOST_TASKS = {
  power: ['wake', 'sleep', 'keep-awake', 'allow-sleep'],
  care: ['updates-check', 'updates-install', 'logs-clean'],
  services: ['restart-syncthing', 'restart-gatus', 'restart-netdata', 'restart-playit']
};
const AGENT_HOSTS = {ark: ['sleep', 'keep-awake', 'allow-sleep', 'updates-check', 'updates-install', 'logs-clean', 'restart-syncthing', 'restart-gatus', 'restart-netdata', 'backup', 'restore-test', 'offsite-copy'],
  atlas: ['wake', 'sleep', 'keep-awake', 'allow-sleep', 'updates-check', 'updates-install', 'logs-clean', 'restart-playit'],
  powerstation: ['wake', 'sleep', 'keep-awake', 'allow-sleep', 'updates-check', 'updates-install', 'logs-clean', 'restart-syncthing', 'pull-copies'],
  'cachyos-x8664': ['updates-check', 'updates-install']};

function renderMachinePanels(view, now) {
  const present = MACHINES.filter(machine => machine.id === 'ark' || view.checks.some(check => check.id === machine.id));
  replaceContent('machine-panels', present.map(machine => {
    const check = view.checks.find(item => item.id === machine.id);
    const hostCheck = hostOf(view, machine.id);
    const look = {...machineLook(machine, machine.id === 'cachyos-x8664' && hostCheck?.display_state === 'online' ? hostCheck : check, now)};
    const data = hostData(view, machine.id);
    if (look.look === 'on' && hotDisks(data).length) Object.assign(look, {look: 'warn', label: 'On, disk almost full'});
    const panel = el('article', 'fig mpanel'); panel.id = `panel-${machine.id}`; panel.tabIndex = -1; panel.dataset.state = look.look;
    const head = put(el('div', 'mpanel-head'), lightFor(look.look), el('h3', '', machine.name), el('span', `label${look.look === 'warn' ? ' problem' : ''}`, look.label));
    if (data) head.append(spread('span', 'label mpanel-meta', [isNumber(data.uptime_s) ? `Up ${duration(data.uptime_s)}` : '', data.boot_at ? `Booted ${shortTime(data.boot_at)}` : '', isNumber(data.cores) ? `${data.cores} cores` : '', isNumber(data.memory_total_bytes) ? bytes(data.memory_total_bytes) : '']));
    put(panel, head);
    if (data) {
      put(panel, put(el('div', 'graphs'), GRAPHS.map(spec => graph(machine.id, spec, data.history))));
      const hot = hotDisks(data);
      put(panel, put(el('div', 'mpanel-cols'),
        put(el('div', 'mpanel-col'), el('span', 'label', 'Disks'), listOf(data.disks).length ? diskRows(data.disks, hostCheck?.display_state === 'stale') : el('p', 'note', 'No disks reported.'), hot.length ? el('p', 'note problem', `More than ${DISK_ALERT}% full: ${hot.map(disk => disk.mount).join(', ')}`) : null),
        put(el('div', 'mpanel-col'), el('span', 'label', 'State'), idleLine(data.idle, now), updatesLine(data.updates, now),
          safeEntries(data.services).length ? put(el('p', 'panel-line chips'), safeEntries(data.services).map(([name, up]) => put(el('span', 'chip'), lightFor(up ? 'on' : 'warn'), el('span', '', name)))) : null)));
    } else {
      const why = hostCheck ? (look.look === 'off' ? `${machine.name} is off, so it has no live report. Wake it to see its graphs.` : hostCheck.summary || 'No report from this machine.') : AGENT_HOSTS[machine.id] ? 'The agent on this machine is not set up yet.' : machine.role;
      put(panel, el('p', 'panel-line', why), dataList(machineFacts(machine, check, view, now), 'data-list'));
    }
    const verbs = AGENT_HOSTS[machine.id] || [];
    if (verbs.length) {
      const groups = [['Power', HOST_TASKS.power], ['Care', HOST_TASKS.care], ['Services', HOST_TASKS.services]]
        .map(([title, list]) => taskGroup(title, list.filter(verb => verbs.includes(verb) && (title !== 'Power' || powerFits(verb, check))).map(verb => `${machine.id}.${verb}`), view)).filter(Boolean);
      put(panel, put(el('div', 'task-groups'), groups));
    }
    if (!fromSaved && !unreachable && hostCheck?.display_state === 'online' && data?.updates?.reboot_at &&
        Date.parse(data.updates.reboot_at) > now) {
      put(panel, put(el('div', 'control'), el('p', 'panel-line problem', `Automatic restart scheduled for ${shortTime(data.updates.reboot_at)}.`),
        taskNode(`${machine.id}.cancel-update-reboot`, view)));
    }
    const report = latestEvidence(hostCheck) || latestEvidence(check);
    if (report) put(panel, put(el('p', 'note'), el('span', '', 'Last report '), observedTime(report, now)));
    if (hostCheck) put(panel, checked(hostCheck, now));
    return panel;
  }));
  revealPanel();
}

function renderAttention(view, now) {
  const disclosure = $('overview-attention');
  if (view.feedStale) { disclosure.hidden = true; return; }
  const rows = [];
  const add = (name, reason, check, state = check.display_state, lastReported = null) => {
    const lastOnline = name === check.name && snapshot.events.find(event => event.check_id === check.id && event.state === 'online');
    const evidence = lastReported || (state === 'stale' ? latestEvidence(check) : lastOnline?.at);
    rows.push(put(el('li', 'attention-row'), lightFor(state === 'stale' ? 'unknown' : 'warn'),
      put(el('div', 'attention-reason'), checkLink(check, name), el('span', '', reason), evidence
        ? put(el('span', 'note'), el('span', '', lastReported ? 'Checked ' : state === 'stale' ? 'Last report ' : 'Last recorded online '), observedTime(evidence, now))
        : null)));
  };
  const isProblem = check => ['failed', 'unreachable', 'offline'].includes(check.display_state);
  for (const machine of MACHINES) {
    const check = find(view, item => item.id === machine.id);
    if (!check) continue;
    const look = machineLook(machine, check, now);
    const host = hostOf(view, machine.id);
    if (look.group === 'needs') add(machine.name, check.summary || look.label, check);
    if (look.group === 'stale') add(machine.name, 'Device status is stale.', check);
    if (look.group !== 'on' || !host) continue;
    if (isProblem(host) || host.display_state === 'stale') {
      add(machine.name, host.display_state === 'stale' ? 'Machine statistics are stale.' : host.summary || 'Machine report unavailable.', host);
    }
    if (host.display_state !== 'online') continue;
    for (const disk of hotDisks(host.data)) {
      const free = isNumber(disk.free_bytes) ? `, ${bytes(disk.free_bytes)} free` : '';
      add(machine.name, `Disk ${disk.mount} is ${pct(disk.used_percent)} full${free}`, host, 'failed', host.checked_at);
    }
  }
  for (const check of view.checks) {
    if (MACHINES.some(machine => machine.id === check.id) || ['host', 'ssh', 'backup', 'wake'].includes(check.kind)) continue;
    if (check.kind === 'gatus' && check.display_state === 'failed' && !check.error) {
      const failures = listOf(check.data?.services).filter(service => service.state === 'failed' && !service.expected);
      if (failures.length) {
        failures.forEach(service => add(service.name || 'Gatus', 'Service check failed.', check, 'failed', service.last_check_at));
        continue;
      }
    }
    if (check.kind === 'syncthing' && check.display_state !== 'stale' && !check.error) {
      const folders = listOf(check.data?.folders);
      for (const folder of folders) {
        const name = `Sync: ${folder.label || folder.id}`;
        if (folder.errors > 0 || folder.state === 'error') add(name, folder.errors > 0 ? `${folder.errors} folder error${folder.errors === 1 ? '' : 's'}` : 'Folder reports an error.', check);
        else if (unchangedSeconds(folder, check) >= 3600) add(name, `${backlogText(folder)}, unchanged for at least ${duration(unchangedSeconds(folder, check))}`, check);
      }
      if (folders.some(folder => folder.errors > 0 || folder.state === 'error')) continue;
    }
    if (isProblem(check)) add(check.name, check.summary || titleCase(check.display_state), check);
    if (check.display_state === 'stale') add(check.name, 'The last reading is too old to use.', check);
  }
  disclosure.hidden = !rows.length;
  const summary = $('attention-summary');
  summary.textContent = `Needs attention (${rows.length})`;
  replaceContent('attention-content', put(el('ul', 'attention-list'), rows));
}

// ---- Overview tools: one list, one row per service. A problem moves its row to the top. ----
function tile(id, title, look, line, sub, task, view, link) {
  const node = el('article', 'fig tile'); node.id = `tile-${id}`; node.dataset.state = look;
  put(node, put(el('div', 'fig-head'), el('span', 'label', title), lightFor(look)), el('b', `tile-line${look === 'warn' ? ' problem' : ''}`, line), sub ? el('p', 'note', sub) : null);
  if (task) put(node, taskNode(task, view, {compact: true}));
  if (link) { const a = el('a', 'panel-link tile-link', link[1]); a.href = `#${link[0]}`; put(node, a); }
  return node;
}

function renderTiles(view, now) {
  const tiles = [];
  const sync = find(view, 'syncthing');
  if (sync) {
    const folders = listOf(sync.data?.folders), busy = folders.filter(folder => folder.state === 'syncing' || Number(folder.need_items) > 0);
    tiles.push(tile('sync', 'Sync', sync.display_state === 'online' ? (busy.length ? 'on' : 'on') : lookOf(sync.display_state),
      sync.display_state !== 'online' ? titleCase(sync.display_state) : busy.length ? `Syncing ${busy.map(folder => folder.label || folder.id).join(', ')}` : `${folders.length} folders up to date`,
      sync.data?.connections ? `${valueText(sync.data.connections.connected)} of ${valueText(sync.data.connections.total)} peers connected` : '', 'syncthing.rescan', view, ['storage', 'Sync & backups']));
  }
  const backup = find(view, 'backup');
  if (backup) {
    const jobsList = listOf(backup.data?.backups), newest = jobsList.map(item => timestamp(item.last_success_at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
    tiles.push(tile('backups', 'Backups', backup.display_state === 'online' ? 'on' : lookOf(backup.display_state), newest ? `Last backup ${relativeTime(new Date(newest).toISOString(), now)}` : 'No backup recorded',
      null, null, view, ['storage', 'Sync & backups']));
  } else {
    tiles.push(tile('backups', 'Backups', 'unknown', 'Project pending', '', null, view, ['storage', 'Sync & backups']));
  }
  const mc = find(view, 'minecraft');
  if (mc) {
    const onAtlas = mc.data?.host === 'atlas';
    const name = `${onAtlas ? 'atlas.minecraft-' : 'minecraft.'}${mc.display_state === 'online' ? 'stop' : 'start'}`;
    tiles.push(tile('minecraft', 'Minecraft', lookOf(mc.display_state), `${mc.display_state === 'online' ? 'Running' : titleCase(mc.display_state)} on ${onAtlas ? 'Atlas' : 'Ark'}`,
      mc.display_state === 'online' ? `Players ${playerText(mc.data) || 'unknown'}` : onAtlas && mc.data?.atlas_online === false ? 'Atlas is offline' : '', name, view, mc.display_state === 'online' ? ['services', 'Services'] : ['minecraft-diagnosis', 'Why is Minecraft offline?']));
  }
  const net = find(view, 'internet');
  if (net) tiles.push(tile('internet', 'Internet', lookOf(net.display_state), net.data?.reachable ? `${valueText(net.data.latency_ms)} ms` : titleCase(net.display_state), net.data?.target ? `to ${net.data.target}` : '', 'ark.speed-test', view, ['services', 'Services']));
  const ts = find(view, 'tailscale');
  if (ts) {
    const offers = ts.data?.self_offers_exit_node === true;
    tiles.push(tile('tailscale', 'Tailscale', lookOf(ts.display_state), `${valueText(ts.data?.online_peers ?? ts.data?.peers_online)} of ${valueText(ts.data?.total_peers ?? ts.data?.peers_total)} peers online`,
      offers ? 'Ark offers an exit node' : 'Ark is not an exit node', offers ? 'ark.exit-node-off' : 'ark.exit-node-on', view, ['services', 'Services']));
  }
  const forgejo = find(view, 'forgejo');
  if (forgejo) {
    const runs = listOf(forgejo.data?.repos).flatMap(repo => listOf(repo.ci)).sort((a, b) => timestamp(b.at) - timestamp(a.at));
    const run = runs[0];
    tiles.push(tile('forgejo', 'CI', lookOf(forgejo.display_state), run ? `${run.name || 'CI'} ${run.status === 'success' ? 'passed' : run.status || 'ran'}` : titleCase(forgejo.display_state), run ? relativeTime(run.at, now) : forgejo.summary, null, view, ['services', 'Services']));
  }
  const certs = find(view, 'certificates');
  if (certs) {
    const soonest = listOf(certs.data?.certificates).filter(cert => isNumber(cert.days_left)).sort((a, b) => a.days_left - b.days_left)[0];
    tiles.push(tile('certs', 'Certificates', soonest && soonest.days_left < 14 ? 'warn' : lookOf(certs.display_state), soonest ? `Next expiry in ${soonest.days_left} days` : titleCase(certs.display_state), soonest ? String(soonest.target).split('.')[0] : '', null, view, ['services', 'Services']));
  }
  const spark = find(view, 'spark');
  if (spark) tiles.push(tile('spark', 'Spark', lookOf(spark.display_state), spark.display_state === 'online' ? 'Answering' : titleCase(spark.display_state), spark.data?.relay_ok === false ? 'Relay failing' : spark.data?.version ? `Firmware ${spark.data.version}` : '', null, view, ['services', 'Services']));
  replaceContent('tiles', tiles);
}

// ---- Sync: Ark is the hub; Powerstation and the laptop sync with it. ----
const chainNodes = new Map();
function renderChain(view, sync) {
  const chain = $('sync-chain');
  const ids = [['powerstation', 'Powerstation'], ['ark', 'Ark'], ['cachyos-x8664', 'Laptop']];
  if (!chainNodes.size) {
    chain.replaceChildren();
    chain.dataset.open = 'false';
    chain.addEventListener('click', () => { chain.dataset.open = String(chain.dataset.open !== 'true'); });
    ids.forEach(([id, name], index) => {
      if (index) { const wire = put(el('span', 'wire'), el('i'), el('i')); chainNodes.set(`wire-${index}`, wire); chain.append(wire); }
      const node = put(el('span', 'node'), el('span', 'light unknown'), el('span', 'label', name));
      chainNodes.set(id, node); chain.append(node);
    });
  }
  const moving = syncing(sync);
  if (moving) chain.dataset.sync = ''; else delete chain.dataset.sync;
  ids.forEach(([id], index) => {
    const check = view.checks.find(item => item.id === id);
    const machine = MACHINES.find(item => item.id === id);
    const look = machineLook(machine, check).look;
    const node = chainNodes.get(id); node.dataset.state = look;
    node.children[0].className = `light ${look}`;
    if (id !== 'ark') { const wire = chainNodes.get(`wire-${index === 0 ? 1 : 2}`); wire.dataset.live = String(look === 'on'); if (index === 0) wire.dataset.dir = 'left'; }
  });
}

function backlogText(folder) {
  return [isNumber(folder.need_items) ? `${folder.need_items} item${folder.need_items === 1 ? '' : 's'} pending` : '',
    isNumber(folder.need_bytes) ? bytes(folder.need_bytes) : ''].filter(Boolean).join(', ');
}
function unchangedSeconds(folder, sync) {
  return (timestamp(sync.source_time) - timestamp(folder.backlog_unchanged_since)) / 1000;
}

function folderLabel(folder, stale) {
  const state = String(folder.state || 'unknown');
  if (stale) return ['stale', 'Stale'];
  if (Number(folder.errors) > 0 || ['error', 'failed'].includes(state)) return ['warn', `${valueText(folder.errors)} errors`];
  if (state === 'syncing' || Number(folder.need_items) > 0) return ['sync', `Syncing, ${valueText(folder.need_items)} left`];
  if (state === 'idle') return ['on', 'Up to date'];
  return ['unknown', titleCase(state)];
}

function renderSync(view, now) {
  const sync = find(view, 'syncthing');
  renderChain(view, sync);
  if (!sync) return replaceContent('sync-content', empty('Not checked yet.'));
  const stale = sync.display_state === 'stale';
  const folders = listOf(sync.data?.folders);
  const busy = folders.filter(folder => folderLabel(folder, stale)[0] === 'sync');
  const headline = stale ? `Last heard ${relativeTime(sync.last_success, now)}` : sync.display_state !== 'online' ? sync.summary || titleCase(sync.display_state)
    : busy.length ? `Syncing ${busy.map(folder => folder.label || folder.id).join(', ')}` : `All ${folders.length} folders up to date`;
  const rows = folders.map(folder => {
    const [look, label] = folderLabel(folder, stale);
    const name = el('span', 'folder-name', folder.label || folder.id || 'Unnamed folder');
    const pending = !stale && (folder.need_items > 0 || folder.need_bytes > 0);
    const unchanged = unchangedSeconds(folder, sync);
    const row = el('li', 'folder'); setVar(row, '--i', String(folders.indexOf(folder)));
    return put(row, put(el('span', 'folder-main'), lightFor(look === 'sync' ? 'on' : look), name),
      el('span', `label folder-state${look === 'warn' ? ' problem' : ''}`, label), el('span', 'folder-size', bytes(folder.local_bytes)),
      pending ? el('span', `note folder-backlog${unchanged >= 3600 ? ' problem' : ''}`,
        `${backlogText(folder)}${unchanged >= 60 ? `, unchanged for at least ${duration(unchanged)}` : ''}`) : null);
  });
  const nodes = [el('b', `fig-line${sync.display_state === 'online' ? '' : ' problem'}`, headline), rows.length ? put(el('ul', 'folders'), rows) : empty('No folder states available.')];
  if (folders.length && !folders.some(folder => folder.id === 'coding')) nodes.push(el('p', 'note problem', 'The coding folder is missing from this report.'));
  const connections = sync.data?.connections;
  if (connections) nodes.push(el('p', 'note', `Peers connected: ${valueText(connections.connected)} of ${valueText(connections.total)}`));
  nodes.push(taskGroup('Tasks', ['syncthing.rescan', 'ark.restart-syncthing'], view), checked(sync, now));
  replaceContent('sync-content', nodes);
}

const JOB_NAMES = {'ark-essential': 'Ark essentials', 'off-device': 'Off-device copy', offsite: 'Off-device copy', 'powerstation-copy': 'Powerstation copy'};
const MARKS = {done: ['✓', 'Backed up'], none: ['', 'No run'], pending: ['', 'Not yet'], late: ['!', 'Too old'], unknown: ['?', 'Not known'], failed: ['✕', 'Failed']};
const tickList = nights => put(el('ol', 'nights'), nights.map((night, i) => {
  const [glyph, words] = MARKS[night.mark];
  const li = put(el('li', 'night'), el('span', 'tick', glyph), el('span', 'label', night.label)); setVar(li, '--i', String(i));
  li.dataset.mark = night.mark; li.title = `${night.label}: ${night.words || words}`; li.setAttribute('aria-label', `${night.label}: ${night.words || words}`);
  return li;
}));
function wakeBlock(wake, now) {
  const last = wake?.last, at = last?.answered_at || last?.started_at;
  const look = !last ? 'unknown' : last.result === 'failed' ? 'bad' : last.pull_result === 'ok' ? 'on' : 'warn';
  const next = timestamp(wake?.next_at);
  const lines = [el('p', `note${look === 'on' ? '' : ' problem'}`, `Last night: ${wakeText(last)}${at ? `, ${clock(at)}` : ''}`)];
  if (Number.isFinite(next)) lines.push(el('p', 'note', `Next wake ${clock(wake.next_at)}, after Ark's backup`));
  return put(el('div', 'job'), put(el('div', 'job-head'), el('b', '', 'Powerstation wake, last 7 nights'), lightFor(look)), tickList(wakeNights(wake)), ...lines);
}
function renderBackups(view, now) {
  const backup = find(view, 'backup');
  if (!backup) return replaceContent('backup-content', [empty('No backup recorded.')]);
  const limit = backup.data?.freshness_limit_seconds;
  const rows = listOf(backup.data?.backups).map(item => {
    const ticks = tickList(backupNights(item, limit, now));
    const tested = item.restore_tested_at && ['passed', 'verified', 'online', 'success'].includes(item.restore_status);
    const ps = item.id === 'powerstation-copy';
    const line = item.last_success_at ? `${ps ? 'Last verified pull' : 'Last backup'} ${relativeTime(item.last_success_at, now)}` : ps ? 'No verified pull yet' : 'No backup recorded';
    const latest = ps && item.latest_result && item.latest_result !== 'ok' ? `, latest pull ${item.latest_result === 'stale' ? 'found an old backup' : item.latest_result}` : '';
    const restore = tested ? `restore test passed ${relativeTime(item.restore_tested_at, now)}` : item.restore_status === 'failed' ? 'restore test failed' : 'restore not tested';
    const look = backup.display_state === 'stale' ? 'unknown' : ps ? copyAgeLook(item, now) : stateName(item.state) === 'online' ? 'on' : stateName(item.state) === 'untested' ? 'unknown' : 'warn';
    return put(el('div', 'job'), put(el('div', 'job-head'), el('b', '', JOB_NAMES[item.id] || titleCase(item.id || 'Backup')), lightFor(look)), ticks, el('p', `note${tested && !latest && look !== 'bad' ? '' : ' problem'}`, `${line}${latest}, ${restore}`));
  });
  if (backup.data?.wake) rows.push(wakeBlock(backup.data.wake, now));
  replaceContent('backup-content', [...(rows.length ? rows : [empty('No backup records available.')]), checked(backup, now)]);
}

// ---- Services ----
function renderServices(view, now) {
  const gatus = find(view, 'gatus');
  setToolState('gatus-tool-state', gatus);
  if (!gatus) replaceContent('service-content', empty('Not checked yet.'));
  else {
    const rows = listOf(gatus.data?.services || gatus.data?.checks).map(service => {
      const state = gatus.display_state === 'stale' ? 'unknown' : stateName(service.state) === 'online' ? 'on' : stateName(service.state) === 'stopped' ? 'off' : 'warn';
      return put(el('li', 'service'), lightFor(state), el('span', '', service.name || 'Unnamed service'), el('span', 'label', isNumber(service.checks) ? `${valueText(service.successes)}/${valueText(service.checks)}` : titleCase(service.state)));
    });
    replaceContent('service-content', [rows.length ? put(el('ul', 'services'), rows) : empty('No service observations available.'), taskGroup('Tasks', ['ark.restart-gatus'], view), checked(gatus, now)]);
  }
  const netdata = find(view, 'netdata');
  const ark = find(view, 'ark');
  setToolState('netdata-tool-state', netdata);
  const stats = [['CPU', netdata?.data?.cpu_percent ?? hostData(view, 'ark')?.cpu_percent], ['RAM', netdata?.data?.memory_used_percent ?? ark?.data?.memory_used_percent], ['Disk', ark?.data?.disk_used_percent]];
  const nodes = [put(el('div', 'stats'), stats.map(([name, value]) => put(el('div', `stat${isNumber(value) && value >= 90 ? ' warn' : ''}`), el('span', 'label', name), el('strong', '', isNumber(value) ? `${value.toFixed(1)}%` : '—'))))];
  const load = ark?.data;
  if (load) nodes.push(el('p', 'note', `Load 1 / 5 / 15 min: ${[load.cpu_load_1m, load.cpu_load_5m, load.cpu_load_15m].map(value => isNumber(value) ? value.toFixed(2) : '—').join(' / ')}${isNumber(load.disk_free_bytes) ? `, ${bytes(load.disk_free_bytes)} free` : ''}`));
  if (snapshot?.started_at) nodes.push(el('p', 'note', `Dashboard up ${duration(Math.max(0, now - timestamp(snapshot.started_at)) / 1_000)}`));
  nodes.push(taskGroup('Tasks', ['ark.restart-netdata'], view));
  if (netdata) nodes.push(checked(netdata, now));
  replaceContent('netdata-content', netdata || ark ? nodes : empty('Not checked yet.'));
  renderMinecraft(view, now);
  renderTailscale(view, now); renderInternet(view, now); renderForgejo(view, now); renderCerts(view, now); renderSpark(view, now);
}

function renderMinecraftDiagnosis(view, minecraft, now) {
  const onAtlas = minecraft?.data?.host === 'atlas';
  const steps = [];
  const add = (name, state, reason, at) => steps.push({name, state, reason, at});
  if (onAtlas) {
    const atlas = find(view, check => check.id === 'atlas');
    const ssh = find(view, check => check.id === 'ssh-atlas');
    const currentPeer = atlas && !['stale', 'unknown', 'untested'].includes(atlas.display_state) ? atlas.data?.tailscale_online : null;
    add('Atlas on Tailscale', typeof currentPeer === 'boolean' ? currentPeer ? 'on' : 'off' : 'unknown',
      currentPeer === true ? 'Atlas is connected.' : currentPeer === false ? 'Atlas is off or not connected.' : 'No current peer reading.', latestEvidence(atlas));
    add('Atlas SSH', ssh?.display_state === 'online' ? 'on' : ['offline', 'unreachable', 'failed'].includes(ssh?.display_state) ? 'warn' : 'unknown',
      ssh?.display_state === 'stale' ? 'SSH reading is stale.' : ssh?.summary || 'No independent SSH check available.', ssh?.checked_at);
    add('Proxmox container 7002', 'unknown', 'Its state is not independently reported.');
  }
  const state = minecraft?.display_state;
  const playable = state === 'online';
  add('Minecraft server', playable ? 'on' : state === 'stopped' ? 'off' : ['failed', 'unreachable'].includes(state) ? 'warn' : 'unknown',
    state === 'stale' ? 'The Minecraft reading is stale.' : minecraft?.summary || 'No current server reading.', latestEvidence(minecraft));
  const gatus = find(view, 'gatus');
  const playit = listOf(gatus?.data?.services).find(service => service.name === 'Minecraft through Playit');
  const fresh = !view.feedStale && gatus && !gatus.error && !['stale', 'disabled', 'untested'].includes(gatus.display_state);
  const at = timestamp(playit?.last_check_at);
  const current = fresh && Number.isFinite(at) && now - at <= (gatus.stale_after_seconds || 45) * 1000;
  const result = current ? playit.state : 'unknown';
  add('Public connection through Playit', result === 'online' ? 'on' : result === 'stopped' ? 'off' : result === 'failed' ? 'warn' : 'unknown',
    result === 'online' ? 'The public check passed.' : result === 'failed' ? 'The public check failed.' :
      result === 'stopped' ? 'The public check reports an expected stop.' : 'No current public check.', playit?.last_check_at);
  const first = steps.find(step => ['off', 'warn'].includes(step.state));
  replaceContent('minecraft-check-path', [
    first ? el('p', `note${first.state === 'warn' ? ' problem' : ''}`, first.name === 'Atlas on Tailscale' && first.state === 'off'
      ? 'Atlas is off, so Minecraft cannot run. Wake Atlas first.' : `First reported interruption: ${first.name}`) : null,
    put(el('ol', 'diagnosis-steps'), steps.map(step => put(el('li', 'diagnosis-step'),
      put(el('span', 'attention-name'), lightFor(step.state), el('b', '', step.name)),
      el('p', 'note', step.reason), step.at ? put(el('p', 'note'), el('span', '', 'Reading '), observedTime(step.at, now)) : null)))
  ]);
}

function renderMinecraft(view, now) {
  const minecraft = find(view, 'minecraft');
  renderMinecraftDiagnosis(view, minecraft, now);
  if (!minecraft) return replaceContent('minecraft-content', empty('Not checked yet.'));
  const onAtlas = minecraft.data?.host === 'atlas';
  const state = minecraft.display_state;
  const words = state === 'online' ? 'Running' : state === 'stopped' ? 'Stopped' : titleCase(state);
  const nodes = [put(el('div', 'state'), lightFor(lookOf(state)), el('b', 'fig-line', `${words} on ${onAtlas ? 'Atlas' : 'Ark'}`)), el('p', 'note', minecraft.summary || '')];
  if (state === 'online') nodes.push(dataList([['Players connected', playerText(minecraft.data) || 'Unavailable']]));
  const panel = minecraft.data?.panel_url;
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?\/$/i.test(panel || '')) { const a = el('a', 'tool-link', 'Open the Minecraft panel'); a.href = panel; a.target = '_blank'; a.rel = 'noopener'; nodes.push(a); }
  const prefix = onAtlas ? 'atlas.minecraft-' : 'minecraft.';
  const names = state === 'online' ? [`${prefix}stop`] : [`${prefix}start`];
  if (onAtlas) names.push('atlas.restart-playit');
  nodes.push(taskGroup('Tasks', names, view), el('p', 'note', 'An empty server stops itself after one hour.'), checked(minecraft, now));
  replaceContent('minecraft-content', nodes);
}

function renderTailscale(view, now) {
  const ts = find(view, 'tailscale');
  if (!ts) return replaceContent('tailscale-content', empty('Not checked yet.'));
  const peers = listOf(ts.data?.peers);
  const rows = peers.map(peer => put(el('li', 'peer'), lightFor(peer.online ? 'on' : 'off'), el('span', 'peer-name', `${peer.name || 'Unnamed'}${peer.self ? ' (Ark)' : ''}`),
    el('span', 'label', peer.self ? 'This machine' : peer.online ? titleCase(peer.path || 'online') : peer.last_seen ? `Seen ${relativeTime(peer.last_seen, now)}` : 'Offline')));
  const offers = ts.data?.self_offers_exit_node === true;
  const using = ts.data?.exit_node_in_use;
  replaceContent('tailscale-content', [
    el('b', `fig-line${ts.display_state === 'online' ? '' : ' problem'}`, ts.display_state === 'online' ? `${valueText(ts.data?.online_peers ?? ts.data?.peers_online)} of ${valueText(ts.data?.total_peers ?? ts.data?.peers_total)} peers online` : ts.summary || titleCase(ts.display_state)),
    rows.length ? put(el('ul', 'peers'), rows) : null,
    el('p', 'note', `${offers ? 'Ark offers itself as an exit node.' : 'Ark is not an exit node.'}${using ? ` Ark uses ${using} as its exit node.` : ''}`),
    taskGroup('Exit node', [offers ? 'ark.exit-node-off' : 'ark.exit-node-on'], view), checked(ts, now)]);
}

function renderInternet(view, now) {
  const net = find(view, 'internet');
  const tasks = taskGroup('Tasks', ['ark.speed-test'], view);
  if (!net) return replaceContent('internet-content', [empty('The internet check is not set up.'), tasks]);
  replaceContent('internet-content', [put(el('div', 'state'), lightFor(lookOf(net.display_state)), el('b', 'fig-line', net.data?.reachable ? `${valueText(net.data.latency_ms)} ms to ${net.data.target || 'the test site'}` : net.summary || titleCase(net.display_state))), tasks, checked(net, now)]);
}

function renderForgejo(view, now) {
  const forgejo = find(view, 'forgejo');
  if (!forgejo) return replaceContent('forgejo-content', empty('Forgejo is not set up.'));
  const repos = listOf(forgejo.data?.repos).map(repo => put(el('div', 'repo'), el('b', '', String(repo.repo || 'Repository')),
    put(el('ul', 'commits'), [...listOf(repo.ci).slice(0, 2).map(run => put(el('li', 'commit'), lightFor(run.status === 'success' ? 'on' : ['running', 'waiting', 'queued'].includes(run.status) ? 'idle' : 'warn'), el('span', '', `${run.name || 'CI'}: ${run.title || ''}`), el('span', 'label', `${titleCase(run.status || '?')}, ${relativeTime(run.at, now)}`))),
      ...listOf(repo.commits).slice(0, 4).map(commit => put(el('li', 'commit'), el('code', 'sha', String(commit.sha || '').slice(0, 8)), el('span', '', commit.title || ''), el('span', 'label', relativeTime(commit.at, now))))])));
  replaceContent('forgejo-content', [forgejo.display_state === 'online' ? null : el('b', 'fig-line problem', forgejo.summary || titleCase(forgejo.display_state)), ...(repos.length ? repos : [empty('No repositories reported.')]), checked(forgejo, now)]);
}

function renderCerts(view, now) {
  const certs = find(view, 'certificates');
  if (!certs) return replaceContent('certs-content', empty('No certificates are watched.'));
  const rows = listOf(certs.data?.certificates).map(cert => {
    const soon = !cert.ok || (isNumber(cert.days_left) && cert.days_left < 14);
    return put(el('li', 'service'), lightFor(soon ? 'warn' : 'on'), el('span', '', String(cert.target || '?').replace(/\.[a-z0-9-]+\.ts\.net/, '')), el('span', `label${soon ? ' problem' : ''}`, cert.ok ? `${cert.days_left} days` : 'Not readable'));
  });
  replaceContent('certs-content', [rows.length ? put(el('ul', 'services'), rows) : empty('No certificates reported.'), el('p', 'note', 'Tailscale renews these by itself; amber below 14 days.'), checked(certs, now)]);
}

function renderSpark(view, now) {
  const spark = find(view, 'spark');
  if (!spark) return replaceContent('spark-content', empty('Not checked yet.'));
  const d = spark.data || {};
  const yes = value => value === true ? 'Yes' : value === false ? 'No' : '—';
  replaceContent('spark-content', [put(el('div', 'state'), lightFor(lookOf(spark.display_state)), el('b', 'fig-line', spark.display_state === 'online' ? 'Answering signed requests' : spark.summary || titleCase(spark.display_state))),
    dataList([['Firmware', d.version || '—'], ['Up', isNumber(d.uptime_s) ? duration(d.uptime_s) : '—'], ['Clock synced', yes(d.ntp_synced)], ['Relay', d.relay_ok === true ? 'OK' : d.relay_ok === false ? `Failing (${valueText(d.relay_errors)} errors)` : '—'],
      ['Wi-Fi', isNumber(d.wifi_rssi) ? `${d.wifi_rssi} dBm, ${valueText(d.wifi_drops)} drops` : '—'], ['Wakes waiting', valueText(d.pending_wakes)]]),
    el('p', 'note', 'Wake buttons are on the Atlas and Powerstation cards.'), checked(spark, now)]);
}

// ---- Checks ----
function renderDiagnostics(checks, now) {
  const opened = new Set([...$('diagnostic-content').querySelectorAll('details.diagnostic[open]')].map(node => node.id));
  const filtered = checks.filter(check => matchesCheck(check, $('check-search').value, $('state-filter').value));
  const rows = filtered.map(check => {
    const detail = el('details', 'diagnostic'); detail.id = checkTarget(check); detail.open = opened.has(detail.id);
    const summary = el('summary'); summary.dataset.focusKey = `summary-${check.id}`;
    put(summary, el('span', 'diagnostic-name', check.name), el('span', 'label diagnostic-kind', check.kind === 'ssh' ? 'SSH' : titleCase(check.kind)), badge(check.display_state), put(el('span', 'label diagnostic-age'), observedTime(check.checked_at, now)));
    const body = el('div', 'diagnostic-body');
    put(body, el('p', '', check.summary || 'No summary provided.'), el('p', 'note', check.explanation || 'No explanation supplied.'), dataList([
      ['Check ID', check.id], ['Shown as', titleCase(check.display_state)], ['Last reported state', titleCase(check.state)], ['Last known state', titleCase(check.last_known_state || 'unknown')], ['Last check', fullTime(check.checked_at)], ['Last success', fullTime(check.last_success)], ['Source time', fullTime(check.source_time)], ['Duration', `${valueText(check.duration_ms)} ms`], ['Stale after', isNumber(check.stale_after_seconds) ? duration(check.stale_after_seconds) : 'Unknown'],
    ]));
    if (check.display_state === 'stale') put(body, el('p', 'note problem', 'Kept for context. These readings are too old to show current health.'));
    if (check.error) put(body, el('p', 'note problem', `${titleCase(check.error.category || 'unknown')}: ${check.error.message || 'Check failed without a detailed error.'} ${check.error.retryable ? 'It will be retried.' : 'Check the configuration.'}`));
    const dependencies = (check.depends_on || []).map(id => { const source = checks.find(item => item.id === id); return source ? checkLink(source, `${source.name} (${titleCase(source.display_state)})`) : el('span', '', `${id} (unknown)`); });
    put(body, el('h4', 'label', 'Depends on'), dependencies.length ? put(el('div', 'dependency-links'), dependencies) : el('p', 'note', 'Nothing.'));
    put(body, el('h4', 'label', 'Reported data'), safeEntries(check.data).length ? dataTree(check.data) : el('p', 'note', 'None.'));
    return put(detail, summary, body);
  });
  replaceContent('diagnostic-content', rows.length ? rows : empty(checks.length ? 'No checks match these filters.' : 'Not reported yet.'));
}

// ---- Activity ----
function renderEvents(now) {
  const events = [...(snapshot?.events || [])].sort((a, b) => (b.sequence || 0) - (a.sequence || 0)).slice(0, 100);
  $('event-count').textContent = `${events.length} recent check changes`;
  replaceContent('event-list', events.length ? events.map(event => {
    const look = {online: 'on', stopped: 'off', offline: 'off', disabled: 'off', untested: 'unknown', unknown: 'unknown', stale: 'unknown'}[stateName(event.state)] || 'warn';
    return put(el('li', 'event'), lightFor(look), put(el('div', 'event-content'), el('p', 'event-message', event.message), el('p', 'label event-meta', [event.check_id || 'Platform', event.state ? titleCase(event.state) : ''].filter(Boolean).join(': '))), put(el('span', 'label'), observedTime(event.at, now)));
  }) : put(el('li', 'empty-state', snapshot ? 'No check changes yet.' : 'Not reported yet.')));
  replaceContent('task-log', taskLog.length ? taskLog.map(entry => put(el('li', 'event'), lightFor(entry.phase === 'done' ? 'on' : 'warn'),
    put(el('div', 'event-content'), el('p', 'event-message', `${entry.label} on ${entry.who}`), el('p', `event-meta${entry.phase !== 'done' ? ' problem' : ''}`, entry.message)), el('span', 'label', relativeTime(new Date(entry.at).toISOString(), now))))
    : el('li', 'empty-state', 'No tasks run from this page yet.'));
}

// ---- Sidebar marks: an amber light beside a section that has a problem ----
function renderNav(view, groups) {
  const bad = check => check && ['failed', 'unreachable'].includes(check.display_state);
  const mark = (id, warn, text = '') => {
    const node = $(id); if (!node) return;
    node.replaceChildren(...(text ? [el('span', `nav-count${warn ? ' problem' : ''}`, text)] : warn ? [lightFor('warn')] : []));
  };
  mark('nav-machines', groups.includes('needs'));
  mark('nav-storage', bad(find(view, 'syncthing')) || bad(find(view, 'backup')));
  mark('nav-services', ['gatus', 'netdata', 'minecraft', 'tailscale', 'internet', 'forgejo', 'certificates', 'spark'].some(kind => bad(find(view, kind))));
  const attention = view.checks.filter(check => ATTENTION.has(check.display_state)).length;
  mark('nav-checks', attention > 0, attention ? String(attention) : '');
  const running = [...jobs.values()].filter(job => job.phase === 'running').length;
  mark('nav-activity', false, running ? `${running} running` : '');
}

function renderHeader(view, now, groups) {
  const title = $('overall-title');
  title.textContent = !snapshot ? 'No report yet' : view.feedStale ? 'Observations are stale' : groups.length ? countsLine(groups) : 'No machines reported';
  title.className = snapshot && (view.feedStale || groups.includes('needs')) ? 'problem' : '';
  const controlled = snapshot?.mode === 'controlled';
  $('mode-label').textContent = controlled ? 'Owner controls on' : 'Read-only';
  const status = $('feed-status');
  status.textContent = feedError ? (unreachable ? 'Ark unreachable' : 'Feed unavailable') : fromSaved ? 'Checking Ark…' : snapshot ? `Updated ${relativeTime(snapshot.generated_at, now)}` : 'Connecting…';
  status.title = snapshot ? fullTime(snapshot.generated_at) : '';
  status.className = `label age${feedError || view.feedStale ? ' stale' : ''}`;
  let notice = '';
  if (feedError) notice = `${feedError}${snapshot ? ` Showing ${fromSaved ? 'the last report saved on this device' : 'what Ark reported'}, from ${fullTime(snapshot.generated_at)}.` : ''}`;
  if (fromSaved && !feedError) notice = `Showing the last report saved on this device, from ${fullTime(snapshot.generated_at)}, while Ark answers.`;
  // The wake button shows at once with a saved report: no waiting to learn that Ark sleeps.
  $('asleep').hidden = !(unreachable || fromSaved);
  showWake();
  if (view.feedStale && snapshot) notice = `${notice ? `${notice} ` : ''}This report is old. Current states are unknown.`;
  if (!snapshot && !notice) notice = "Waiting for Ark's first report.";
  $('connection-notice').textContent = notice;
  $('connection-notice').hidden = !notice;
  const announcement = `${title.textContent}. ${notice}`;
  if (announcement !== lastAnnouncement && (groups.includes('needs') || notice || !lastAnnouncement)) { if (![...jobs.values()].some(job => job.phase === 'running')) say(announcement); lastAnnouncement = announcement; }
}

function render() {
  if (!isMounted) return;
  const now = Date.now(); const view = current();
  const groups = snapshot ? renderMachines(view, now) : [];
  renderHeader(view, now, groups);
  renderNav(view, groups);
  if (!snapshot) return;
  renderAttention(view, now); renderTiles(view, now); renderMachinePanels(view, now); renderSync(view, now); renderBackups(view, now); renderServices(view, now); renderDiagnostics(view.checks, now); renderEvents(now);
}

function reloadOnce(message) {
  if (reloading) return;
  reloading = true; feedError = message; render();
  setTimeout(() => window.location.reload(), 800);
}
// A rejected snapshot may mean this page predates the server. Reload at most once per five minutes so a genuinely bad response cannot cause a loop.
function reloadAllowed() {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem('ark-invalid-reload') || 0) < 300_000) return false;
    window.sessionStorage.setItem('ark-invalid-reload', String(Date.now()));
    return true;
  } catch { return false; }
}

async function refresh() {
  if (request || !isMounted) return;
  request = new AbortController(); const controller = request;
  $('refresh').disabled = true; $('refresh').setAttribute('aria-busy', 'true');
  // A page opened from its saved copy gives up sooner: Ark answers in under a second when awake.
  const limit = fromSaved && !feedError ? 4_000 : 8_000;
  const timer = setTimeout(() => controller.abort(), limit);
  try {
    const response = await fetch('/api/v1/status', {signal: controller.signal, cache: 'no-store', credentials: 'same-origin', headers: {'Accept': 'application/json'}});
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('authorization');
      if (response.status === 429) throw new Error('rate_limit');
      throw new Error('service');
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('invalid_snapshot');
    const body = await response.text();
    if (body.length > 1_048_576) throw new Error('invalid_snapshot');
    const parsed = JSON.parse(body);
    if (typeof parsed?.version === 'string') {
      if (loadedVersion === null) loadedVersion = parsed.version;
      else if (parsed.version !== loadedVersion) { reloadOnce('The dashboard was updated. Reloading this page…'); return; }
    }
    snapshot = validateSnapshot(parsed); receivedAt = Date.now(); feedError = ''; unreachable = false; fromSaved = false;
    saveSnapshot(body, receivedAt);
    $('demo-notice').hidden = response.headers.get('X-Ark-Demo') !== '1';
  } catch (error) {
    // A timeout or a failed connection usually means Ark is asleep; server replies (403, 429, 5xx) mean it is awake.
    unreachable = error.name === 'AbortError' || error instanceof TypeError;
    const errors = {authorization: 'Access was denied. Check the dashboard identity and tailnet policy.', rate_limit: 'Requests are temporarily rate limited. Automatic refresh will try again.', service: 'Ark returned a service error. Check its readiness and collector logs.'};
    feedError = error.name === 'AbortError' ? `Ark did not answer within ${limit / 1000} seconds. It may be asleep.` : errors[error.message] || (error instanceof SyntaxError || /^invalid_/.test(error.message) ? 'The dashboard returned an invalid telemetry response. If the dashboard was just updated, reload this page.' : (unreachable ? 'Ark could not be reached. It may be asleep, or this device is off Tailscale.' : 'The dashboard could not be reached. Check Ark and your Tailscale connection.'));
    if ((/^invalid_/.test(error.message) || error instanceof SyntaxError) && reloadAllowed()) reloadOnce(`${feedError} Reloading once in case this page is out of date…`);
  } finally {
    clearTimeout(timer); request = null;
    $('refresh').disabled = false; $('refresh').removeAttribute('aria-busy'); render();
  }
}

function revealCheck(id) {
  let target = $(id);
  if (!target && snapshot) { $('check-search').value = ''; $('state-filter').value = 'all'; renderDiagnostics(current().checks, Date.now()); target = $(id); }
  if (target?.matches('details.diagnostic')) { target.open = true; target.scrollIntoView({block: 'start'}); target.querySelector('summary')?.focus({preventScroll: true}); }
}

$('refresh').addEventListener('click', refresh);
$('check-search').addEventListener('input', () => renderDiagnostics(current().checks, Date.now()));
$('state-filter').addEventListener('change', () => renderDiagnostics(current().checks, Date.now()));
window.addEventListener('hashchange', route);
const guide = $('state-guide'); for (const [state, explanation] of Object.entries(STATES)) put(guide, el('dt', '', titleCase(state)), el('dd', '', explanation));
for (const [id, port] of [['gatus-link', '8443'], ['netdata-link', '8444']]) {
  const link = $(id);
  if (window.location.protocol === 'https:') {
    const target = new URL(window.location.href); target.port = port; target.pathname = '/'; target.search = ''; target.hash = ''; link.href = target.href;
  } else {
    link.removeAttribute('target'); link.setAttribute('aria-disabled', 'true'); link.title = 'Tool links work on the deployed HTTPS dashboard.';
  }
}
// Other sites on the tailnet: the Minecraft panel on Atlas.
for (const [id, host, port] of [['minecraft-site', 'atlas', '8447']]) {
  const link = $(id);
  if (window.location.protocol === 'https:') {
    const target = new URL(window.location.origin); target.port = port;
    if (host) target.hostname = target.hostname.replace(/^[^.]+/, host);
    link.href = target.href;
  } else {
    link.removeAttribute('target'); link.setAttribute('aria-disabled', 'true'); link.title = 'Links to other sites work on the deployed HTTPS dashboard.';
  }
}

// Wake through Spark from this device. The key comes from Ark once, while Ark is
// awake (Pair), and stays in this browser as a non-extractable key; Wake Ark then
// talks to Spark over ntfy.sh directly, so it works while Ark sleeps. Until a
// device is paired, the notice says to pair or wake from a paired device.
let wakeState = 'loading'; // loading | ready | unsupported
let waking = false;
let pairing = false;
const arkAnswers = () => snapshot && !unreachable && !fromSaved && !feedError;
const ASLEEP_TEXT = 'Ark is not answering. Spark can wake it.';
const NO_KEY_TEXT = 'Ark is not answering. This browser cannot keep a wake key: wake Ark from another device.';
const UNPAIRED_TEXT = 'Ark is not answering. This device is not paired for wake: use a paired device, or pair this one once Ark is awake.';
function showWake(message) {
  const paired = Boolean(wakeKey);
  $('wake-ark').hidden = !paired;
  const text = $('wake-text');
  if (message !== undefined) text.textContent = message;
  else if (!paired && wakeState === 'unsupported') text.textContent = NO_KEY_TEXT;
  else if (!paired && wakeState === 'ready') text.textContent = UNPAIRED_TEXT;
  else if (text.textContent === UNPAIRED_TEXT) text.textContent = ASLEEP_TEXT;
  $('wake-ark').disabled = waking;
  if (waking) $('wake-ark').setAttribute('aria-busy', 'true'); else $('wake-ark').removeAttribute('aria-busy');
  const pair = $('pair-wake');
  pair.textContent = paired ? 'Forget wake on this device' : 'Pair this device for wake';
  pair.disabled = pairing || waking || wakeState !== 'ready' || (!paired && !arkAnswers());
  if (pairing) return;
  $('wake-status').textContent = wakeState === 'loading' ? "Checking this device's wake pairing…"
    : wakeState === 'unsupported' ? 'This browser cannot keep a wake key. Wake Ark from another device.'
    : paired ? 'Paired. This device can wake Ark, Atlas and Powerstation through Spark, even while all are asleep.'
    : arkAnswers() ? 'Not paired. Pair once now; Wake Ark then works from this device while Ark sleeps.'
    : 'Not paired. Pairing needs Ark awake.';
}
async function pairWake() {
  if (pairing || waking) return;
  if (wakeKey) {
    if (!window.confirm('Forget wake on this device? Pairing again needs Ark awake.')) return;
    try { await forgetKey(); wakeKey = null; } catch (error) { $('wake-status').textContent = error.message; }
    showWake(); render(); return;
  }
  pairing = true; showWake(); const status = $('wake-status');
  status.textContent = 'Asking Ark for the wake key…';
  try {
    const response = await fetch('/api/v1/actions/phone/pair-wake', {method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: {'Accept': 'application/json', 'X-Ark-Action': '1'}});
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 503 ? 'Wake pairing is not set up on Ark yet.' : response.status === 429 ? 'Too many requests. Wait a minute and try again.' : body?.error?.message || 'Ark refused the pairing.');
    const key = await importWakeKey(String(body?.pairing?.key || ''));
    if (body.pairing) body.pairing.key = '';
    status.textContent = 'Checking Spark answers this key…';
    const reply = await sendRelay(key, {c: 'status'}, text => { status.textContent = text; });
    const [major, minor] = String(reply?.version || '').split('.').map(Number);
    if (major === 0 && !(minor >= 3)) throw new Error('Spark needs its phone-wake update (0.3.0 or later) before pairing.');
    await saveKey(key); wakeKey = key;
    pairing = false; showWake(); render();
  } catch (error) {
    pairing = false; showWake(); $('wake-status').textContent = `Not paired. ${error.message}`;
  }
}
async function wakeArk() {
  if (!wakeKey || waking) return;
  waking = true; showWake('Contacting Spark…');
  try {
    const reply = await sendRelay(wakeKey, {c: 'wake', t: 'ark', d: 0}, text => showWake(text));
    if (reply?.queued !== 'ark') throw new Error('Spark did not confirm the Ark wake.');
    showWake('Spark sent the wake. Waiting for Ark…');
    const until = Date.now() + 150_000;
    while (Date.now() < until && isMounted) {
      await new Promise(resolve => setTimeout(resolve, 5_000));
      await refresh();
      if (arkAnswers()) { waking = false; showWake('Ark is awake.'); return; }
    }
    showWake('Spark sent the wake, but Ark has not answered yet. Check its power and Ethernet, then try again.');
  } catch (error) {
    showWake(error.message);
  } finally {
    waking = false; showWake();
  }
}
$('wake-ark').addEventListener('click', wakeArk);
$('pair-wake').addEventListener('click', pairWake);
storedKey().then(key => { wakeKey = key; wakeState = 'ready'; }, () => { wakeState = 'unsupported'; }).finally(() => { showWake(); if (snapshot) render(); });

const poll = setInterval(refresh, 15_000);
const ageing = setInterval(render, 5_000);
window.addEventListener('pagehide', () => { isMounted = false; request?.abort(); clearInterval(poll); clearInterval(ageing); });
window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); refresh(); } });
// Installable app: the service worker keeps the page itself on this device (HTTPS only).
if ('serviceWorker' in navigator) {
  if (window.location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
  // The worker found a new release on Ark and saved it: show it now.
  navigator.serviceWorker.addEventListener('message', event => { if (event.data?.type === 'ark-updated') reloadOnce('The dashboard was updated. Reloading this page…'); });
}
loadSaved();
route();
render();
refresh().then(route);
