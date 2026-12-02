// Gets the report from Ark, keeps the last good one on this device, and knows whether Ark answers.
// The other files read this data. Only this file changes it.
import {byId} from './dom.js';
import {viewNow} from './public-copy.js';
import {redraw} from './redraw.js';
import {deriveSnapshot, validateSnapshot} from './state.js';

export let snapshot = null;
export let feedError = '';
export let unreachable = false; // Ark gave no answer at all, so it is probably asleep.
export let fromSaved = false; // The report shown is the one saved on this device.
export let isOpen = true; // False once the browser leaves the page.

let receivedAt = 0;
let request = null;
let loadedVersion = null;
let isReloading = false;

const SAVED_KEY = 'ark-last-snapshot';
const RELOADED_KEY = 'ark-invalid-reload';
const RELOAD_PAUSE_MS = 300_000;
const LARGEST_REPORT = 1_048_576;

// A page opened from its saved report gives up sooner: Ark answers in under a second when awake.
const TIME_LIMIT_MS = 8_000;
const TIME_LIMIT_WITH_SAVED_MS = 4_000;

const PROBLEMS = {
  authorization: 'Access was denied. Check the dashboard identity and tailnet policy.',
  rate_limit: 'Requests are temporarily rate limited. Automatic refresh will try again.',
  service: 'Ark returned a service error. Check its readiness and collector logs.'
};

export function currentView() {
  return deriveSnapshot(snapshot, viewNow(), receivedAt);
}

export function arkAnswers() {
  return snapshot !== null && !unreachable && !fromSaved && !feedError;
}

export function loadSavedReport() {
  try {
    const saved = window.localStorage.getItem(SAVED_KEY);
    if (!saved) return;
    const {at, body} = JSON.parse(saved);
    if (!Number.isFinite(at) || typeof body !== 'string') return;

    snapshot = validateSnapshot(JSON.parse(body));
    receivedAt = at;
    fromSaved = true;
  } catch {
    // Not readable: start without a saved report.
  }
}

// No answer at all, or none yet while a saved report is shown. A refusal is an answer.
export function isArkSilent() {
  return unreachable || (fromSaved && !feedError);
}

export function abortAfter(milliseconds) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), milliseconds);
  return controller.signal;
}

export async function refresh() {
  if (request || !isOpen) return;

  const controller = new AbortController();
  request = controller;
  showRefreshing(true);

  const limit = fromSaved && !feedError ? TIME_LIMIT_WITH_SAVED_MS : TIME_LIMIT_MS;
  const timer = setTimeout(() => controller.abort(), limit);
  try {
    await receiveReport(controller.signal);
  } catch (error) {
    handleFailure(error, limit);
  } finally {
    clearTimeout(timer);
    request = null;
    showRefreshing(false);
    redraw();
  }
}

function showRefreshing(isRefreshing) {
  const button = byId('refresh');
  button.disabled = isRefreshing;
  if (isRefreshing) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}

async function receiveReport(signal) {
  const response = await fetch('/api/v1/status', {
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {'Accept': 'application/json'}
  });
  if (!response.ok) throw new Error(problemWith(response.status));
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('invalid_snapshot');

  const body = await response.text();
  if (body.length > LARGEST_REPORT) throw new Error('invalid_snapshot');
  const report = JSON.parse(body);
  if (isFromAnotherVersion(report)) {
    reloadOnce('The dashboard was updated. Reloading this page…');
    return;
  }

  // Ark has just woken while this page was open: the page itself may be an old saved copy.
  if (unreachable) navigator.serviceWorker?.controller?.postMessage({type: 'ark-check'});

  snapshot = validateSnapshot(report);
  receivedAt = viewNow();
  feedError = '';
  unreachable = false;
  fromSaved = false;
  saveReport(body);
  byId('demo-notice').hidden = response.headers.get('X-Ark-Demo') !== '1';
}

function problemWith(status) {
  if (status === 401 || status === 403) return 'authorization';
  if (status === 429) return 'rate_limit';
  return 'service';
}

function isFromAnotherVersion(report) {
  if (typeof report?.version !== 'string') return false;

  loadedVersion ??= report.version;
  return report.version !== loadedVersion;
}

function saveReport(body) {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify({at: receivedAt, body}));
  } catch {
    // Storage is full or blocked: the live view still works.
  }
}

function handleFailure(error, limit) {
  // Without any reply Ark is usually asleep. A reply such as 403, 429 or 503 means it is awake.
  unreachable = error.name === 'AbortError' || error instanceof TypeError;
  feedError = failureText(error, limit);

  if (isInvalidReport(error) && mayReload()) {
    reloadOnce(`${feedError} Reloading once in case this page is out of date…`);
  }
}

function failureText(error, limit) {
  if (error.name === 'AbortError') return `Ark did not answer within ${limit / 1000} seconds. It may be asleep.`;
  if (PROBLEMS[error.message]) return PROBLEMS[error.message];
  if (isInvalidReport(error)) return 'The dashboard returned an invalid telemetry response. If the dashboard was just updated, reload this page.';
  if (unreachable) return 'Ark could not be reached. It may be asleep, or this device is off Tailscale.';
  return 'The dashboard could not be reached. Check Ark and your Tailscale connection.';
}

function isInvalidReport(error) {
  return error instanceof SyntaxError || /^invalid_/.test(error.message);
}

// This page may be older than the server, and then a reload helps. The pause keeps a response that
// really is bad from reloading the page for ever.
function mayReload() {
  try {
    const lastReload = Number(window.sessionStorage.getItem(RELOADED_KEY) || 0);
    if (Date.now() - lastReload < RELOAD_PAUSE_MS) return false;

    window.sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export function reloadOnce(message) {
  if (isReloading) return;

  isReloading = true;
  feedError = message;
  redraw();
  setTimeout(() => window.location.reload(), 800);
}

export function closeFeed() {
  isOpen = false;
  request?.abort();
}
