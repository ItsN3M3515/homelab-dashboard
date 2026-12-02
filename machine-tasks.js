// Which tasks each machine has, and which of them fit the state it is in.

const MACHINE_TASKS = {
  ark: [
    'sleep', 'keep-awake', 'allow-sleep',
    'updates-check', 'updates-install', 'logs-clean',
    'restart-syncthing', 'restart-gatus', 'restart-netdata',
    'backup', 'restore-test'
  ],
  atlas: [
    'wake', 'sleep', 'keep-awake', 'allow-sleep',
    'updates-check', 'updates-install', 'logs-clean',
    'restart-playit'
  ],
  powerstation: [
    'wake', 'sleep', 'keep-awake', 'allow-sleep',
    'updates-check', 'updates-install', 'logs-clean',
    'restart-syncthing', 'pull-copies'
  ],
  'cachyos-x8664': ['updates-check', 'updates-install']
};

const TASK_GROUPS = [
  ['Power', ['wake', 'sleep', 'keep-awake', 'allow-sleep']],
  ['Care', ['updates-check', 'updates-install', 'logs-clean']],
  ['Services', ['restart-syncthing', 'restart-gatus', 'restart-netdata', 'restart-playit']]
];

export function hasTasks(machineId) {
  return Boolean(MACHINE_TASKS[machineId]);
}

function hasTask(machineId, verb) {
  return Boolean(MACHINE_TASKS[machineId]?.includes(verb));
}

// The one task a card offers: wake the machine when it is off, put it to sleep when it is on.
// Decided from the machine's own check, not the card's colour: an amber card can be a machine that
// is on with a full disk, or one that does not answer.
// canWakeDirectly: this device can wake it without Ark, so an old reading is no reason to wait.
export function mainPowerTask(machineId, check, canWakeDirectly = false) {
  const state = check?.display_state;
  const mayBeOff = ['offline', 'unreachable'].includes(state) || (state === 'stale' && canWakeDirectly);
  if (mayBeOff && hasTask(machineId, 'wake')) return `${machineId}.wake`;
  if (state === 'online' && hasTask(machineId, 'sleep')) return `${machineId}.sleep`;
  return null;
}

// Returns [title, task names] for each group of tasks on the machine's panel.
export function taskGroupsOf(machineId, check) {
  return TASK_GROUPS.map(([title, verbs]) => {
    const fitting = verbs.filter(verb => hasTask(machineId, verb) && fitsState(machineId, verb, check));
    return [title, fitting.map(verb => `${machineId}.${verb}`)];
  });
}

function fitsState(machineId, verb, check) {
  if (verb === 'wake') return check?.display_state !== 'online';

  const isPowerTask = TASK_GROUPS[0][1].includes(verb);
  const isOff = check?.display_state === 'offline' && hasTask(machineId, 'wake');
  return !isPowerTask || !isOff;
}
