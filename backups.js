// Backups: one block per backup with a mark for each night, and one for the nightly wake.
import {backupNights, copyAgeLook, wakeNights, wakeText} from './backup-nights.js';
import {append, element, replaceContent, setStyleVariable} from './dom.js';
import {clockTime, relativeTime, timestamp, titleCase} from './format.js';
import {checkedLine, emptyText, light} from './parts.js';
import {stateName} from './state.js';
import {taskGroup} from './task-buttons.js';
import {listOf} from './values.js';
import {find} from './view.js';

const NAMES = {
  'ark-essential': 'Ark essentials',
  'off-device': 'Off-device copy',
  offsite: 'Off-device copy',
  'powerstation-copy': 'Powerstation copy'
};

const MARK_WORDS = {
  done: 'Backed up',
  none: 'No run',
  pending: 'Not yet',
  late: 'Too old',
  unknown: 'Not known',
  failed: 'Failed'
};

const PASSED_WORDS = ['passed', 'verified', 'online', 'success'];
const MOST_NIGHTS_WITH_WORDS = 3;

export function renderBackups(view, now) {
  const backup = find(view, 'backup');
  if (!backup) {
    replaceContent('backup-content', emptyText('No backup recorded.'));
    return;
  }

  const blocks = listOf(backup.data?.backups).map(job => backupBlock(job, backup, now));
  if (backup.data?.wake) blocks.push(wakeBlock(backup.data.wake, backup.isOldReading));
  if (blocks.length === 0) blocks.push(emptyText('No backup records available.'));
  replaceContent('backup-content', [
    ...blocks,
    taskGroup('Tasks', ['ark.backup', 'ark.restore-test', 'powerstation.pull-copies'], view),
    checkedLine(backup, now)
  ]);
}

// A backup can be too old in a fresh reading: that is a problem, not missing information.
export function isBackupTooOld(backup) {
  return backup?.display_state === 'stale' && !backup.isOldReading;
}

// One problem per backup that failed or is too old, for the "Needs attention" list.
export function backupProblems(check, now) {
  return listOf(check.data?.backups).flatMap(job => {
    const reason = backupProblem(job, now);
    return reason ? [{name: backupName(job), reason, check, state: 'failed', checkedAt: check.checked_at}] : [];
  });
}

function backupProblem(job, now) {
  if (job.state === 'failed') return `Backup failed. ${lastBackupText(job, now)}.`;
  if (job.state === 'stale') return `${lastBackupText(job, now)}.`;
  if (job.restore_status === 'failed') return 'Restore test failed.';
  return isPowerstationCopy(job) && job.latest_result === 'failed' ? 'Latest pull failed.' : '';
}

function backupName(job) {
  return NAMES[job.id] || titleCase(job.id || 'Backup');
}

function backupBlock(job, backup, now) {
  const look = backupLook(job, backup, now);
  const latestPull = latestPullText(job);
  const isCalm = isRestoreTested(job) && !latestPull && !['bad', 'warn'].includes(look);
  const text = `${lastBackupText(job, now)}${latestPull}, ${restoreText(job, now)}`;

  const nights = backupNights(job, backup.data?.freshness_limit_seconds, now);
  return append(element('div', 'job'),
    blockHead(look, backupName(job)),
    nightMarks(nights),
    element('p', `note${isCalm ? '' : ' problem'}`, text));
}

function isPowerstationCopy(job) {
  return job.id === 'powerstation-copy';
}

function backupLook(job, backup, now) {
  if (backup.isOldReading) return 'unknown';
  if (isPowerstationCopy(job)) return copyAgeLook(job, now);

  const state = stateName(job.state);
  if (state === 'online') return 'on';
  return state === 'untested' ? 'unknown' : 'warn';
}

function lastBackupText(job, now) {
  const isCopy = isPowerstationCopy(job);
  if (!job.last_success_at) return isCopy ? 'No verified pull yet' : 'No backup recorded';
  return `${isCopy ? 'Last verified pull' : 'Last backup'} ${relativeTime(job.last_success_at, now)}`;
}

// Says how the latest pull went when it did not go well; the last good one is named before it.
function latestPullText(job) {
  const result = job.latest_result;
  if (!isPowerstationCopy(job) || !result || result === 'ok') return '';
  return `, latest pull ${result === 'stale' ? 'found an old backup' : result}`;
}

function isRestoreTested(job) {
  return Boolean(job.restore_tested_at) && PASSED_WORDS.includes(job.restore_status);
}

function restoreText(job, now) {
  if (isRestoreTested(job)) return `restore test passed ${relativeTime(job.restore_tested_at, now)}`;
  if (job.restore_status === 'failed') return 'restore test failed';
  if (job.restore_status === 'untested' && job.restore_tested_at) {
    return `restore test too old, ${relativeTime(job.restore_tested_at, now)}`;
  }
  return 'restore not tested';
}

function wakeBlock(wake, isStale) {
  // The newest night can have no record. An older one must not stand in for it.
  const newestNight = listOf(wake.nights).at(-1);
  const last = newestNight?.result === 'missing' ? newestNight : wake.last;
  const look = isStale ? 'unknown' : wakeLook(last);

  const at = last?.answered_at || last?.started_at;
  const text = `${isStale ? 'Last report' : 'Last night'}: ${wakeText(last)}${at ? `, ${clockTime(at)}` : ''}`;
  const hasNext = Number.isFinite(timestamp(wake.next_at));
  return append(element('div', 'job'),
    blockHead(look, 'Powerstation wake, last 7 nights'),
    nightMarks(wakeNights(wake)),
    element('p', `note${look === 'on' ? '' : ' problem'}`, text),
    hasNext ? element('p', 'note', `Next wake ${clockTime(wake.next_at)}, after Ark's backup`) : null);
}

function wakeLook(last) {
  if (!last) return 'unknown';
  if (last.result === 'failed') return 'bad';
  return last.pull_result === 'ok' ? 'on' : 'warn';
}

function blockHead(look, title) {
  return append(element('div', 'job-head'), light(look), element('b', '', title));
}

// One upright mark per night. A few nights have room for the result in words too.
function nightMarks(nights) {
  const hasRoom = nights.length <= MOST_NIGHTS_WITH_WORDS;
  const marks = nights.map((night, index) => {
    const words = night.words || MARK_WORDS[night.mark];
    const text = append(element('span', 'night-text'),
      element('span', '', night.label),
      hasRoom ? element('span', 'label', words) : null);

    const mark = append(element('li', 'night'), element('span', 'tick'), text);
    setStyleVariable(mark, '--i', String(index));
    mark.dataset.mark = night.mark;
    mark.title = `${night.label}: ${words}`;
    mark.setAttribute('aria-label', `${night.label}: ${words}`);
    return mark;
  });
  return append(element('ol', 'nights'), marks);
}
