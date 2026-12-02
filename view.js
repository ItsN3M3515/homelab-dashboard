// Finds things in the current view of the report: the checks with the state each really has now.
import {MACHINES} from './machines.js';

// Takes a kind of check, such as "gatus", or a function that recognises the check.
export function find(view, wanted) {
  const isWanted = typeof wanted === 'string' ? check => check.kind === wanted : wanted;
  return view.checks.find(isWanted);
}

export function findById(view, id) {
  return view.checks.find(check => check.id === id);
}

// What the agent on a machine reports, apart from whether the machine answers.
export function hostOf(view, machineId) {
  return findById(view, `host-${machineId}`);
}

export function hostData(view, machineId) {
  const host = hostOf(view, machineId);
  const hasReport = ['online', 'stale'].includes(host?.display_state);
  return hasReport ? host.data || {} : null;
}

export function latestEvidence(check) {
  return check?.source_time || check?.last_success;
}

// The machines to show: Ark always, the others once the report has a check for them.
export function presentMachines(view) {
  return MACHINES.filter(machine => machine.id === 'ark' || findById(view, machine.id));
}
