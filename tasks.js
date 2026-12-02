// Runs the tasks behind the buttons: ask Ark or Spark, wait for the result, check that it took effect.
import {announce} from './dom.js';
import {abortAfter, currentView, fromSaved, isArkSilent, refresh, snapshot} from './feed.js';
import {titleCase} from './format.js';
import {machineName} from './machines.js';
import {redraw} from './redraw.js';
import {stopMinecraftQuestion, taskOption, taskSpec} from './task-list.js';
import {find, findById, hostOf} from './view.js';
import {wakeKey} from './wake-pairing.js';
import {sendRelay, WAKE_TARGETS} from './wake.js';

// name -> {phase, message, detail, question, started, finished, label, who}
// phase is confirm, running, done, unconfirmed or failed.
export const jobs = new Map();

// The tasks that ended since this page was opened, newest first.
export const taskLog = [];
const LONGEST_LOG = 30;

const RESULT_SHOWN_MS = 180_000;

const START_LIMIT_MS = 15_000;
const POLL_PAUSE_MS = 2_000;
const POLL_LIMIT_MS = 10_000;
const MOST_POLLS = 1_850; // About an hour.
const MOST_MISSED_POLLS = 30; // About a minute.
const CONFIRM_PAUSE_MS = 5_000;

const MOST_DETAIL_LINES = 6;
const LONGEST_DETAIL = 160;
const LONGEST_ERROR = 200;

const STATE_WORDS = {online: 'is on', offline: 'is off', stopped: 'is stopped'};

// What the agent on a machine must report before these tasks can work there.
const MAINTENANCE_SETUP = {
  'updates-install': 'updates-maintenance',
  'cancel-update-reboot': 'cancel-update-reboot'
};

export function resultIsRecent(job, now = Date.now()) {
  return now - job.finished < RESULT_SHOWN_MS;
}

export function runningTasks() {
  return [...jobs.values()].filter(job => job.phase === 'running').length;
}

// What a button can do now: {label, ready, reason, confirm, working, spec}, or null without a button.
export function optionFor(name, view) {
  const wakeOption = browserWake(name, view);
  if (wakeOption) return wakeOption;

  const option = taskOption(name, snapshot?.controls, view.checks);
  if (!option?.ready) return option;

  const reason = whyNotNow(name, option.spec, view);
  if (reason) return {...option, ready: false, reason};

  if (/minecraft[.-]stop$/.test(name)) option.confirm = stopMinecraftQuestion(find(view, 'minecraft')?.data);
  return option;
}

// A paired device wakes Atlas or Powerstation itself, straight to Spark like Wake Ark, when Ark has
// no wake helper for it or does not answer. The report is then old, so any machine may be off.
function browserWake(name, view) {
  const [host, verb] = name.split('.');
  if (verb !== 'wake' || !wakeKey || !WAKE_TARGETS.includes(host)) return null;
  const arkCanDoIt = snapshot?.controls?.includes(name) && !isArkSilent();
  if (arkCanDoIt) return null;

  const spec = taskSpec(name);
  if (!spec) return null;

  const who = machineName(host);
  const state = findById(view, host)?.display_state;
  if (![...spec.allowed, 'stale'].includes(state)) {
    return {name, spec, label: spec.label, ready: false, reason: spec.needs(who)};
  }
  return {name, spec, label: spec.label, ready: true, browser: true, working: `Asking Spark to wake ${who}…`};
}

export function canWakeDirectly(host) {
  return Boolean(browserWake(`${host}.wake`, currentView())?.ready);
}

function whyNotNow(name, spec, view) {
  if (jobs.get(oppositeSleepTask(name))?.phase === 'running') return 'Sleep policy is being updated';

  // Tasks run on Ark, so none can start while this page shows a saved report.
  if (isArkSilent()) return 'Needs Ark awake';
  if (fromSaved) return 'Needs a new report from Ark';

  const maintenanceReason = whyNoMaintenance(name, spec.host, view);
  if (maintenanceReason) return maintenanceReason;

  const isAtlasOn = findById(view, 'atlas')?.display_state === 'online';
  if (name === 'atlas.minecraft-start' && !isAtlasOn) return 'Needs Atlas on';
  return null;
}

function oppositeSleepTask(name) {
  const [host, verb] = name.split('.');
  if (verb === 'keep-awake') return `${host}.allow-sleep`;
  if (verb === 'allow-sleep') return `${host}.keep-awake`;
  return null;
}

function whyNoMaintenance(name, host, view) {
  const verb = name.split('.')[1];
  const setup = MAINTENANCE_SETUP[verb];
  if (!setup) return null;

  const report = hostOf(view, host);
  if (report?.display_state !== 'online') return `${machineName(host)} is not answering`;
  if (!report.data?.tasks?.includes(setup)) return `Maintenance setup required on ${machineName(host)}`;
  if (verb === 'updates-install' && report.data?.updates?.reboot_at) return 'Automatic restart pending';
  return null;
}

export function askFirst(name, question) {
  jobs.set(name, {phase: 'confirm', question});
  redraw();
}

export function forgetTask(name) {
  jobs.delete(name);
  redraw();
}

export async function runTask(name) {
  if (jobs.get(name)?.phase === 'running') return;

  const option = optionFor(name, currentView());
  if (!option?.ready) {
    forgetTask(name);
    return;
  }

  const job = startJob(name, option);
  try {
    const accepted = option.browser ? await wakeThroughSpark(name, job) : await askArk(name);
    if (isWake(name) && accepted.state === 'running') report(job, 'Request accepted. Waiting for Spark…');

    const result = await waitForResult(accepted);
    await endTask(name, option.spec, job, result);
  } catch (error) {
    if (error.name === 'AbortError') {
      finish(name, 'unconfirmed', 'Not confirmed: Ark did not answer. The task may have started.');
      return;
    }
    const message = String(error.message || 'The task failed.').slice(0, LONGEST_ERROR);
    finish(name, 'failed', message, error.detail);
  }
}

function startJob(name, option) {
  const [target] = name.split('.');
  const job = {
    phase: 'running',
    message: option.working,
    detail: [],
    started: Date.now(),
    label: option.label,
    who: machineName(option.spec.host || target)
  };
  jobs.delete(oppositeSleepTask(name));
  jobs.set(name, job);
  report(job, option.working);
  return job;
}

function report(job, message) {
  job.message = message;
  announce(message);
  redraw();
}

function isWake(name) {
  return name.endsWith('.wake');
}

async function wakeThroughSpark(name, job) {
  const [target] = name.split('.');
  const reply = await sendRelay(wakeKey, {c: 'wake', t: target, d: 0}, text => report(job, text));
  if (reply?.queued !== target) throw new Error(`Spark did not confirm the ${job.who} wake.`);
  return {state: 'succeeded', detail: []};
}

async function askArk(name) {
  const [target, verb] = name.split('.');
  const signal = abortAfter(START_LIMIT_MS);
  const response = await fetch(`/api/v1/actions/${target}/${verb}`, {
    method: 'POST',
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {'Accept': 'application/json', 'X-Ark-Action': '1'}
  });
  const body = await response.json().catch(() => null);
  if (!body && signal.aborted) throw signal.reason;

  const isAccepted = response.status === 202 && typeof body?.action?.id === 'string';
  if (!isAccepted) throw new Error(body?.error?.message || 'Ark refused the request.');
  return body.action;
}

// Returns null when the result cannot be read. The task runs on Ark, so a poll that fails says
// nothing about it: keep asking for about a minute.
async function waitForResult(accepted) {
  let result = accepted;
  let missed = 0;
  for (let polls = 0; polls < MOST_POLLS && result.state === 'running'; polls++) {
    await wait(POLL_PAUSE_MS);
    const {status, action} = await pollTask(result.id);
    if (action) {
      result = action;
      missed = 0;
      continue;
    }

    // 404: Ark restarted and no longer knows this task, so asking again is no use.
    missed++;
    if (status === 404 || missed >= MOST_MISSED_POLLS) return null;
  }
  return result;
}

async function pollTask(id) {
  const response = await fetch(`/api/v1/actions/${id}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(POLL_LIMIT_MS),
    headers: {'Accept': 'application/json'}
  }).catch(() => null);
  if (!response?.ok) return {status: response?.status};

  const body = await response.json().catch(() => null);
  return {status: response.status, action: body?.action};
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function endTask(name, spec, job, result) {
  if (!result) return finish(name, 'unconfirmed', 'Not confirmed: the task status could not be read.');
  if (result.state === 'running') return finish(name, 'unconfirmed', 'Not confirmed: the task is still running.');
  if (result.state !== 'succeeded') return finish(name, 'failed', failureText(result), result.detail);

  if (spec.expect) return confirmByChecks(name, spec, job, result);

  finish(name, 'done', result.message || 'Done.', result.detail);
  await wait(3_000);
  await refresh();
}

function failureText(result) {
  if (result.state === 'timed_out') return 'The task ran out of time.';
  return String(result.message || 'The task failed.').slice(0, LONGEST_ERROR);
}

// A finished command is not proof: the machine's own check has to show the new state.
async function confirmByChecks(name, spec, job, result) {
  job.detail = result.detail || [];
  report(job, isWake(name)
    ? `Spark sent the wake. Waiting for ${job.who} to answer…`
    : 'Sent. Waiting for the next check to confirm…');

  const isConfirmed = await reachesState(spec);
  if (isConfirmed && isArkSilent()) {
    finish(name, 'done', 'Ark has stopped answering.', result.detail);
    return;
  }
  if (isConfirmed) {
    finish(name, 'done', `Confirmed: ${confirmedText(spec)}.`, result.detail);
    return;
  }

  const message = isWake(name)
    ? `Spark sent the wake. ${job.who} has not answered yet.`
    : 'The command finished. The checks have not confirmed it yet.';
  finish(name, 'unconfirmed', message, result.detail);
}

async function reachesState(spec) {
  // Ark cannot report itself asleep: it stops answering.
  const isArkGoingOff = spec.check === 'ark' && spec.expect === 'offline';
  const isReached = () => (isArkGoingOff && isArkSilent())
    || findById(currentView(), spec.check)?.display_state === spec.expect;
  for (let tries = 0; tries < spec.wait; tries++) {
    await refresh();
    if (isReached()) return true;
    await wait(CONFIRM_PAUSE_MS);
  }
  return isReached();
}

function confirmedText(spec) {
  if (spec.check === 'minecraft') return `Minecraft is ${spec.expect === 'online' ? 'running' : 'stopped'}`;
  return `${machineName(spec.check)} ${STATE_WORDS[spec.expect] || titleCase(spec.expect)}`;
}

function finish(name, phase, message, detail = []) {
  const job = jobs.get(name) || {};
  Object.assign(job, {phase, message, detail: detailLines(detail), finished: Date.now()});
  jobs.set(name, job);

  taskLog.unshift({at: Date.now(), name, label: job.label, who: job.who, phase, message});
  taskLog.length = Math.min(taskLog.length, LONGEST_LOG);
  announce(message);
  redraw();
}

function detailLines(detail) {
  if (!Array.isArray(detail)) return [];

  const lines = detail.filter(line => typeof line === 'string');
  return lines.slice(0, MOST_DETAIL_LINES).map(line => line.slice(0, LONGEST_DETAIL));
}
