// The machines of the lab, and what their state means for each of them.
import {relativeTime, titleCase} from './format.js';

// "plan" says what being off means: a server or desktop that sleeps is off as planned, the phone
// simply is not connected, and Ark and Spark should always answer, so their silence is a problem.
export const MACHINES = Object.freeze([
  {id: 'ark', name: 'Ark', ssh: 'ark', plan: 'always', icon: 'ark'},
  {id: 'powerstation', name: 'Powerstation', ssh: 'powerstation', plan: 'sleeps', icon: 'desk'},
  {id: 'atlas', name: 'Atlas', ssh: 'atlas', plan: 'sleeps', icon: 'atlas'},
  {id: 'cachyos-x8664', name: 'Laptop', ssh: 'laptop', plan: 'sleeps', icon: 'laptop'},
  {id: 'spark', name: 'Spark', ssh: '', plan: 'always', icon: 'spark'},
  {id: 'phone', name: 'Phone', ssh: '', plan: 'roams', icon: 'phone'}
]);

export const DISK_ALERT = 85;

// Replaces the look of a machine that is on while one of its disks is above DISK_ALERT.
export const DISK_FULL_LOOK = Object.freeze({look: 'warn', label: 'On, disk almost full', group: 'needs'});

export function machineName(id) {
  const machine = MACHINES.find(machine => machine.id === id);
  return machine?.name || titleCase(id);
}

// look: on | off (asleep as planned, z's) | idle (not connected) | stale (stopped clock)
//       | warn (needs you) | unknown (?)
export function machineLook(machine, check, now = Date.now()) {
  if (!check) return {look: 'unknown', label: 'Not checked', group: 'unknown'};

  const state = check.display_state || 'unknown';
  switch (state) {
    case 'online':
      return {look: 'on', label: 'On', group: 'on'};
    case 'stale':
      return {look: 'stale', label: lastHeard(check, now), group: 'stale'};
    case 'offline':
    case 'stopped':
      return offLook(machine);
    case 'unreachable':
    case 'failed':
      return {look: 'warn', label: 'No answer', group: 'needs'};
    default:
      return {look: 'unknown', label: titleCase(state), group: 'unknown'};
  }
}

// The age of the evidence: when the data was produced if the source says, else Ark's last good poll.
function lastHeard(check, now) {
  const heard = check.source_time || check.last_success;
  return heard ? `Last heard ${relativeTime(heard, now)}` : 'Not heard from';
}

function offLook(machine) {
  if (machine.plan === 'sleeps') return {look: 'off', label: 'Off, as planned', group: 'planned'};
  if (machine.plan === 'roams') return {look: 'idle', label: 'Not connected', group: 'planned'};
  return {look: 'warn', label: 'Off', group: 'needs'};
}

export function countsLine(groups) {
  const count = name => groups.filter(group => group === name).length;
  const needs = count('needs');

  const parts = [
    [needs, needs === 1 ? 'needs you' : 'need you'],
    [count('stale'), 'not heard from'],
    [count('unknown'), 'unknown'],
    [count('on'), 'on'],
    [count('planned'), 'off as planned']
  ];
  return parts
    .filter(([number]) => number > 0)
    .map(([number, words]) => `${number} ${words}`)
    .join(', ');
}

export function hotDisks(data) {
  const disks = Array.isArray(data?.disks) ? data.disks : [];
  return disks.filter(disk => Number.isFinite(disk?.used_percent) && disk.used_percent > DISK_ALERT);
}
