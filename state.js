// Checks the report from the server and decides which state each check really has now.
import {timestamp} from './format.js';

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

const WORST_FIRST = ['failed', 'unreachable', 'stale', 'offline', 'unknown', 'untested'];
const MODES = ['read_only', 'controlled'];

export function stateName(value) {
  return Object.hasOwn(STATES, value) ? value : 'unknown';
}

export function validateSnapshot(snapshot) {
  if (!isSnapshot(snapshot)) throw new Error('invalid_snapshot');

  const seen = new Set();
  for (const check of snapshot.checks) {
    if (!isCheck(check) || seen.has(check.id)) throw new Error('invalid_check');
    seen.add(check.id);
  }

  if (!snapshot.events.every(isEvent)) throw new Error('invalid_event');
  return snapshot;
}

function isSnapshot(value) {
  return isObject(value)
    && value.api_version === 'v1'
    && MODES.includes(value.mode)
    && Number.isFinite(timestamp(value.generated_at))
    && Array.isArray(value.checks)
    && Array.isArray(value.events)
    && isMissingOrTexts(value.controls);
}

function isCheck(value) {
  return isObject(value)
    && typeof value.id === 'string' && value.id !== ''
    && typeof value.name === 'string'
    && typeof value.kind === 'string'
    && Object.hasOwn(STATES, value.state)
    && isMissingOrTexts(value.depends_on)
    && (isMissing(value.data) || isObject(value.data));
}

function isEvent(value) {
  return isObject(value)
    && typeof value.message === 'string'
    && Number.isFinite(timestamp(value.at));
}

function isMissingOrTexts(value) {
  return isMissing(value) || (Array.isArray(value) && value.every(item => typeof item === 'string'));
}

function isMissing(value) {
  return value === null || value === undefined;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deriveSnapshot(snapshot, now = Date.now(), lastReceived = 0) {
  const generated = timestamp(snapshot?.generated_at);
  const isGeneratedLately = Number.isFinite(generated) && now - generated <= FEED_MAX_AGE_MS;
  const isReceivedLately = now - lastReceived <= FEED_MAX_AGE_MS;
  const feedStale = !isGeneratedLately || !isReceivedLately;

  const checks = (snapshot?.checks || []).map(check => {
    // "stale" can also be what the source reports, such as a backup that is too old.
    const isOldReading = feedStale || isTooOld(check, now);
    return {...check, display_state: effectiveState(check, now, feedStale), isOldReading};
  });
  const counts = countStates(checks);
  const overall = overallState(snapshot, checks, counts, feedStale);
  return {checks, counts, overall, feedStale};
}

export function effectiveState(check, now = Date.now(), feedStale = false) {
  const state = stateName(check?.state);
  if (state === 'disabled' || state === 'untested') return state;

  if (feedStale || isTooOld(check, now)) return 'stale';
  if (state === 'online' && !Number.isFinite(timestamp(check?.checked_at))) return 'unknown';
  return state;
}

function isTooOld(check, now) {
  const checked = timestamp(check?.checked_at);
  const measured = timestamp(check?.source_time);
  const maxAge = check?.stale_after_seconds > 0 && Number.isFinite(check.stale_after_seconds)
    ? check.stale_after_seconds * 1_000
    : FEED_MAX_AGE_MS;
  // An unreadable time is NaN, and a comparison with NaN is false.
  return now - checked > maxAge || now - measured > maxAge;
}

function countStates(checks) {
  const counts = Object.fromEntries(Object.keys(STATES).map(state => [state, 0]));
  for (const check of checks) counts[check.display_state]++;
  return counts;
}

function overallState(snapshot, checks, counts, feedStale) {
  if (!snapshot) return 'unknown';
  if (feedStale) return 'stale';

  const reported = stateName(snapshot.overall);
  if (reported !== 'online') return reported;
  if (checks.length === 0) return 'unknown';
  return WORST_FIRST.find(state => counts[state] > 0) || 'online';
}

export function matchesCheck(check, search, state) {
  const text = [check.id, check.name, check.kind, check.display_state, check.summary || '', ...(check.depends_on || [])]
    .join(' ')
    .toLowerCase();
  if (!text.includes(search.trim().toLowerCase())) return false;

  if (state === 'all') return true;
  if (state === 'attention') return ATTENTION.has(check.display_state);
  return check.display_state === state;
}

export function syncing(sync) {
  const folders = sync?.data?.folders;
  return Array.isArray(folders) && folders.some(isFolderBusy);
}

function isFolderBusy(folder) {
  return ['syncing', 'sync-preparing'].includes(folder?.state) || Number(folder?.need_items) > 0;
}
