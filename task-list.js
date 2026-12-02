// Every task a button can start: its words, when it is allowed, and what should be true afterwards.
import {MACHINES, machineName} from './machines.js';

const ON = ['online'];

// Mirrors internal/platform/actions.go: the server only accepts the names it built from its own
// settings, and lists the enabled ones in snapshot.controls.
//
// allowed, needs: the states a task may start in, and the reason shown in any other state.
// confirm:        the question asked before anything is sent. Without one it runs on click.
// expect, wait:   the state the check should reach, and how many times the page looks for it.
export const TASKS = Object.freeze({
  wake: {
    label: 'Wake',
    group: 'power',
    allowed: ['offline', 'unreachable'],
    needs: machine => `Needs ${machine} off`,
    working: machine => `Asking Spark to wake ${machine}…`,
    expect: 'online',
    wait: 36
  },
  sleep: {
    label: 'Sleep',
    group: 'power',
    danger: true,
    confirm: machine => `Put ${machine} to sleep now? Its agent refuses if it is busy (syncing, backing up or players online).`,
    expect: 'offline',
    wait: 18
  },
  // Only shown under a Sleep that was refused as busy, so the reasons are on screen first.
  'sleep-force': {
    label: 'Force sleep',
    group: 'power',
    danger: true,
    confirm: machine => `Force ${machine} to sleep anyway? This skips the busy checks listed above, and anything still running there is cut off. VMs are still asked to stop cleanly first.`,
    expect: 'offline',
    wait: 18
  },
  'keep-awake': {label: 'Keep awake 1h', group: 'power'},
  'allow-sleep': {label: 'Allow sleep', group: 'power'},

  'updates-check': {
    label: 'Check for updates',
    group: 'care',
    working: () => 'Checking for updates. Nothing is installed…'
  },
  'updates-install': {
    label: 'Install updates',
    group: 'care',
    working: machine => `Updating ${machine}…`
  },
  'cancel-update-reboot': {label: 'Cancel automatic restart', group: 'care'},
  'logs-clean': {
    label: 'Clear old logs',
    group: 'care',
    confirm: machine => `Delete old system logs on ${machine}? Recent logs are kept.`
  },

  'restart-syncthing': {
    label: 'Restart Syncthing',
    group: 'services',
    confirm: machine => `Restart Syncthing on ${machine}? Syncing pauses for a few seconds.`
  },
  'restart-gatus': {
    label: 'Restart Gatus',
    group: 'services',
    confirm: machine => `Restart Gatus on ${machine}? Its checks pause for a few seconds.`
  },
  'restart-netdata': {
    label: 'Restart Netdata',
    group: 'services',
    confirm: machine => `Restart Netdata on ${machine}? Its graphs pause for a few seconds.`
  },
  'restart-playit': {
    label: 'Restart playit',
    group: 'services',
    confirm: machine => `Restart playit on ${machine}? Players outside the tailnet drop for a few seconds.`
  },

  backup: {
    label: 'Back up now',
    group: 'backup',
    confirm: () => 'Back up Ark now and copy it to Drive? Forgejo pauses for a few seconds.',
    working: () => 'Backing up. This takes about a minute…'
  },
  'restore-test': {
    label: 'Run a restore test',
    group: 'backup',
    confirm: () => 'Restore the latest backup into a scratch folder and compare it? Nothing live is touched.'
  },
  'pull-copies': {
    label: 'Pull backup copies',
    group: 'backup',
    confirm: () => 'Have Powerstation pull fresh copies of the backups now?'
  },

  'exit-node-on': {
    label: 'Offer exit node',
    group: 'network',
    confirm: () => 'Let tailnet devices send their internet traffic through Ark?'
  },
  'exit-node-off': {
    label: 'Stop exit node',
    group: 'network',
    danger: true,
    confirm: () => 'Stop offering Ark as an exit node? Devices using it lose internet until they switch.'
  },
  'speed-test': {
    label: 'Test speed',
    group: 'network',
    working: () => 'Downloading a test file…'
  },

  'minecraft-start': {
    label: 'Start Minecraft',
    group: 'services',
    check: 'minecraft',
    allowed: ['stopped'],
    needs: () => 'Needs the server stopped and Atlas on',
    confirm: machine => `Start Minecraft on ${machine}? It stops by itself after one hour with no players.`,
    expect: 'online',
    wait: 12
  },
  // Its question depends on the players online: see stopMinecraftQuestion.
  'minecraft-stop': {
    label: 'Stop Minecraft',
    group: 'services',
    danger: true,
    check: 'minecraft',
    allowed: ['online'],
    needs: () => 'Needs the server running',
    expect: 'stopped',
    wait: 12
  }
});

const RESCAN = {
  label: 'Rescan folders',
  group: 'sync',
  target: 'syncthing',
  check: 'syncthing',
  allowed: ON,
  needs: () => 'Needs a current Syncthing status'
};

// What a task button should do right now: run, or stay disabled with a plain reason.
export function taskOption(name, controls, checks) {
  const spec = taskSpec(name);
  if (!spec) return null;

  const machine = machineName(spec.host || 'ark');
  const option = {name, spec, label: spec.label, ready: false};
  if (!Array.isArray(controls)) return {...option, reason: 'Read-only'};
  if (!controls.includes(name)) return {...option, reason: `Not set up on ${machine}`, setup: false};

  const check = (checks || []).find(check => check.id === checkIdOf(spec));
  if (!spec.allowed.includes(check?.display_state)) return {...option, reason: spec.needs(machine)};

  return {
    ...option,
    ready: true,
    confirm: spec.confirm?.(machine),
    working: spec.working?.(machine) || `${spec.label}…`
  };
}

// Finds the task behind a name such as "atlas.wake". A name the page does not know gives null.
export function taskSpec(name) {
  if (name === 'syncthing.rescan') return RESCAN;
  if (name === 'minecraft.start') return {...TASKS['minecraft-start'], target: 'minecraft', host: 'ark'};
  if (name === 'minecraft.stop') return {...TASKS['minecraft-stop'], target: 'minecraft', host: 'ark'};

  const [host, verb] = String(name).split('.');
  const task = TASKS[verb];
  if (!task || !MACHINES.some(machine => machine.id === host)) return null;

  return {
    ...task,
    target: host,
    host,
    check: task.check || host,
    allowed: task.allowed || ON,
    needs: task.needs || (machine => `Needs ${machine} on`)
  };
}

// The laptop's own check only says that it answers. Its tasks need the agent on it.
function checkIdOf(spec) {
  return spec.host === 'cachyos-x8664' ? `host-${spec.host}` : spec.check;
}

export function stopMinecraftQuestion(data) {
  return `Stop Minecraft? ${whoIsPlaying(data?.players_online)}. A backup runs after it stops.`;
}

function whoIsPlaying(players) {
  if (!Number.isInteger(players) || players < 0) {
    return 'The player count is unavailable, so connected players may be disconnected';
  }
  if (players === 0) return 'No players appear to be connected';
  if (players === 1) return 'About 1 player is connected and will be disconnected';
  return `About ${players} players are connected and will be disconnected`;
}
