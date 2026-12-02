// The "Needs attention" list on the Overview: each problem with its reason and its last evidence.
import {backupProblems} from './backups.js';
import {append, byId, element, replaceContent} from './dom.js';
import {snapshot} from './feed.js';
import {bytes, duration, percentText, titleCase} from './format.js';
import {hotDisks, machineLook, MACHINES} from './machines.js';
import {checkLink, light, observedTime} from './parts.js';
import {backlogText, unchangedSeconds} from './sync.js';
import {isNumber, listOf} from './values.js';
import {findById, hostOf, latestEvidence} from './view.js';

const BACKLOG_ALERT_S = 3_600;

// These checks are shown with their machine or in their own section, so they get no row here.
const KINDS_SHOWN_ELSEWHERE = ['host', 'ssh', 'wake'];

// A problem is {name, reason, check}. state and checkedAt are set when they are not the check's own.
export function renderAttention(view, now) {
  const list = byId('overview-attention');
  if (view.feedStale) {
    list.hidden = true;
    return;
  }

  const problems = [
    ...MACHINES.flatMap(machine => machineProblems(machine, view, now)),
    ...view.checks.filter(hasOwnRow).flatMap(check => serviceProblems(check, now))
  ];
  list.hidden = problems.length === 0;
  byId('attention-summary').textContent = `Needs attention (${problems.length})`;
  const rows = problems.map(problem => attentionRow(problem, now));
  replaceContent('attention-content', append(element('ul', 'attention-list'), rows));
}

function hasOwnRow(check) {
  const isMachine = MACHINES.some(machine => machine.id === check.id);
  return !isMachine && !KINDS_SHOWN_ELSEWHERE.includes(check.kind);
}

function machineProblems(machine, view, now) {
  const check = findById(view, machine.id);
  if (!check) return [];

  const {name} = machine;
  const look = machineLook(machine, check, now);
  if (look.group === 'needs') return [{name, reason: check.summary || look.label, check}];
  if (look.group === 'stale') return [{name, reason: 'Device status is stale.', check}];

  const host = hostOf(view, machine.id);
  if (look.group !== 'on' || !host) return [];
  if (host.display_state === 'stale') return [{name, reason: 'Machine statistics are stale.', check: host}];
  if (hasFailed(host)) return [{name, reason: host.summary || 'Machine report unavailable.', check: host}];
  if (host.display_state !== 'online') return [];
  return hotDisks(host.data).map(disk => diskProblem(name, disk, host));
}

function hasFailed(check) {
  return ['failed', 'unreachable', 'offline'].includes(check.display_state);
}

function diskProblem(name, disk, host) {
  const free = isNumber(disk.free_bytes) ? `, ${bytes(disk.free_bytes)} free` : '';
  const reason = `Disk ${disk.mount} is ${percentText(disk.used_percent)} full${free}`;
  return {name, reason, check: host, state: 'failed', checkedAt: host.checked_at};
}

function serviceProblems(check, now) {
  if (check.kind === 'backup' && !check.isOldReading) {
    // Without records the check itself failed. A failed wake is in the Backups section.
    return listOf(check.data?.backups).length > 0 ? backupProblems(check, now) : ownProblem(check);
  }
  if (check.kind === 'gatus') {
    const failures = failedServices(check);
    return failures.length > 0 ? failures : ownProblem(check);
  }
  if (check.kind === 'syncthing') {
    const {errors, all} = folderProblems(check);
    return errors > 0 ? all : [...all, ...ownProblem(check)];
  }
  return ownProblem(check);
}

function ownProblem(check) {
  const {name} = check;
  if (check.display_state === 'stale') return [{name, reason: 'The last reading is too old to use.', check}];
  if (hasFailed(check)) return [{name, reason: check.summary || titleCase(check.display_state), check}];
  return [];
}

function failedServices(gatus) {
  if (gatus.display_state !== 'failed' || gatus.error) return [];

  const failures = listOf(gatus.data?.services).filter(service => service.state === 'failed' && !service.expected);
  return failures.map(service => ({
    name: service.name || 'Gatus',
    reason: 'Service check failed.',
    check: gatus,
    state: 'failed',
    checkedAt: service.last_check_at
  }));
}

function folderProblems(sync) {
  if (sync.display_state === 'stale' || sync.error) return {errors: 0, all: []};

  const folders = listOf(sync.data?.folders);
  const all = folders.map(folder => {
    const reason = hasError(folder) ? errorText(folder) : backlogReason(folder, sync);
    return reason && {name: `Sync: ${folder.label || folder.id}`, reason, check: sync};
  });
  return {errors: folders.filter(hasError).length, all: all.filter(Boolean)};
}

function hasError(folder) {
  return folder.errors > 0 || folder.state === 'error';
}

function errorText(folder) {
  if (!(folder.errors > 0)) return 'Folder reports an error.';
  return `${folder.errors} folder error${folder.errors === 1 ? '' : 's'}`;
}

function backlogReason(folder, sync) {
  const unchanged = unchangedSeconds(folder, sync);
  if (!(unchanged >= BACKLOG_ALERT_S)) return null; // Also when the age is not known.
  return `${backlogText(folder)}, unchanged for at least ${duration(unchanged)}`;
}

function attentionRow(problem, now) {
  const {name, reason, check, state = check.display_state} = problem;
  const [label, at] = evidenceOf(problem, state);
  const evidence = at ? append(element('span', 'note'), element('span', '', label), observedTime(at, now)) : null;

  return append(element('li', 'attention-row'),
    light(state === 'stale' ? 'unknown' : 'warn'),
    append(element('div', 'attention-reason'), checkLink(check, name), element('span', '', reason), evidence));
}

function evidenceOf({name, check, checkedAt}, state) {
  if (checkedAt) return ['Checked ', checkedAt];
  if (state === 'stale') return ['Last report ', latestEvidence(check)];

  // Only for a row about the check itself, not about a folder or machine behind it.
  if (name !== check.name) return [];
  const lastOnline = snapshot.events.find(event => event.check_id === check.id && event.state === 'online');
  return ['Last recorded online ', lastOnline?.at];
}
