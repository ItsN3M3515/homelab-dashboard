// Draws a task as one control: its button, the question before it, its progress and its result.
import {append, button, element} from './dom.js';
import {fromSaved, snapshot, unreachable} from './feed.js';
import {duration} from './format.js';
import {askFirst, forgetTask, jobs, optionFor, resultIsRecent, runTask} from './tasks.js';
import {hostOf} from './view.js';

const PROGRESS_SHOWN_AFTER_S = 5;

// The stages of an update, as the machine reports them.
const UPDATE_STAGES = new Map([
  ['snapshot', 'Creating a system snapshot…'],
  ['download', 'Downloading system packages…'],
  ['packages', 'Installing system packages…'],
  ['packages-slow', 'Still installing system packages after 25 minutes…'],
  ['aur', 'Handling AUR packages…'],
  ['flatpak', 'Updating Flatpak apps…'],
  ['firmware', 'Checking firmware updates…'],
  ['cleanup', 'Checking configuration files and cleaning the package cache…'],
  ['services', 'Checking services and whether a restart is needed…']
]);

export function taskGroup(title, names, view) {
  const nodes = names.map(name => taskNode(name, view)).filter(Boolean);
  if (nodes.length === 0) return null;

  return append(element('div', 'task-group'),
    element('span', 'label', title),
    append(element('div', 'task-list'), nodes));
}

// compact is for cards, where the reason for a disabled button sits in its tooltip.
export function taskNode(name, view, {label, compact = false} = {}) {
  const option = optionFor(name, view);
  if (!option) return null;

  const job = jobs.get(name);
  const text = label || option.label;
  const box = element('div', `task${compact ? ' compact' : ''}`);

  if (job?.phase === 'confirm') {
    box.classList?.add('asking');
    return append(box, element('p', 'control-warning', job.question), confirmButtons(name, option, text));
  }

  const stage = updateStage(name, option, view);
  const isRunning = job?.phase === 'running';
  // The last report can be from before the end, so a fresh result wins over its stage.
  const hasEnded = job && job.phase !== 'unconfirmed' && resultIsRecent(job);
  if (isRunning || (stage && !hasEnded)) {
    return append(box, workingRow(name, text, isRunning ? job : null, stage), element('span', 'progress'));
  }

  append(box, startRow(name, option, text, compact));
  if (job && resultIsRecent(job)) append(box, resultLine(job), resultDetail(job));
  return append(box, forceSleepNode(name, job, view));
}

function confirmButtons(name, option, text) {
  const look = option.spec.danger ? 'danger' : 'primary';
  return append(element('div', 'control-actions'),
    button(`Confirm ${text.toLowerCase()}`, `btn control-button control-confirm ${look}`, `confirm-${name}`, () => runTask(name)),
    button('Cancel', 'btn control-cancel', `cancel-${name}`, () => forgetTask(name)));
}

// An update can also have been started somewhere else; the machine then still reports its stage.
function updateStage(name, option, view) {
  if (!name.endsWith('.updates-install') || fromSaved || unreachable) return null;

  const host = hostOf(view, option.spec.host);
  if (host?.display_state !== 'online') return null;
  return UPDATE_STAGES.get(host.data?.updates?.stage);
}

function workingRow(name, text, job, stage) {
  const busy = button(text, 'btn control-button working', `act-${name}`, () => {});
  busy.disabled = true;
  busy.setAttribute('aria-busy', 'true');

  const seconds = job ? Math.max(0, Math.round((Date.now() - job.started) / 1000)) : 0;
  const elapsed = seconds >= PROGRESS_SHOWN_AFTER_S ? ` ${duration(seconds)}` : '';
  return append(element('div', 'task-row'),
    busy,
    element('span', 'task-note', `${stage || job.message}${elapsed}`));
}

function startRow(name, option, text, compact) {
  const start = button(text, 'btn control-button', `act-${name}`, () => {
    if (option.confirm) askFirst(name, option.confirm);
    else runTask(name);
  });
  const row = append(element('div', 'task-row'), start);
  if (option.ready) return row;

  start.disabled = true;
  start.title = option.reason;
  start.dataset.reason = option.setup === false ? 'setup' : 'state';
  if (!compact) append(row, element('span', 'task-note', option.reason));
  return row;
}

export function resultLine(job) {
  return element('p', `task-result${job.phase === 'done' ? '' : ' problem'}`, job.message);
}

function resultDetail(job) {
  if (!job.detail?.length) return null;
  return append(element('ul', 'task-detail'), job.detail.map(line => element('li', '', line)));
}

// Force sleep is offered only after Sleep was refused because the machine is busy. It stays while
// its own job runs or reports, even when the result of the refused Sleep is gone.
function forceSleepNode(name, sleepJob, view) {
  const [host, verb] = name.split('.');
  if (verb !== 'sleep') return null;

  const forceName = `${host}.sleep-force`;
  if (!snapshot?.controls?.includes(forceName)) return null;
  if (!wasRefusedAsBusy(sleepJob) && !isInUse(jobs.get(forceName))) return null;
  return taskNode(forceName, view);
}

function wasRefusedAsBusy(job) {
  if (job?.phase !== 'failed' || !resultIsRecent(job)) return false;
  return /^Not going to sleep: busy/.test(job.detail?.[0] || '');
}

function isInUse(job) {
  if (!job) return false;
  return ['confirm', 'running'].includes(job.phase) || resultIsRecent(job);
}
