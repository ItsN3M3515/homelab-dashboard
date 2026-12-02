// The panel of each machine in the Machines section: graphs, disks, state and tasks.
import {diskRings} from './disk-rings.js';
import {append, dataList, element, replaceContent, spread} from './dom.js';
import {drawing} from './drawings.js';
import {fromSaved, unreachable} from './feed.js';
import {bytes, clockTime, dayAndTime, duration, eitherWord, playerText, relativeTime, timestamp, titleCase} from './format.js';
import {graph, GRAPHS} from './graphs.js';
import {hasTasks, taskGroupsOf} from './machine-tasks.js';
import {DISK_ALERT, DISK_FULL_LOOK, hotDisks, machineLook} from './machines.js';
import {checkedLine, light, observedTime} from './parts.js';
import {taskGroup, taskNode} from './task-buttons.js';
import {entriesOf, isNumber, listOf} from './values.js';
import {find, findById, hostData, hostOf, latestEvidence, presentMachines} from './view.js';
import {revealPanel} from './views.js';

const LAPTOP = 'cachyos-x8664';
const MOST_REASONS = 4;
const MANY_UPDATES = 25;

export function renderMachinePanels(view, now) {
  replaceContent('machine-panels', presentMachines(view).map(machine => machinePanel(machine, view, now)));
  revealPanel();
}

function machinePanel(machine, view, now) {
  const check = findById(view, machine.id);
  const hostCheck = hostOf(view, machine.id);
  const data = hostData(view, machine.id);
  const look = panelLook(machine, check, hostCheck, data, now);

  const panel = element('article', 'fig mpanel');
  panel.id = `panel-${machine.id}`;
  panel.tabIndex = -1;
  panel.dataset.state = look.look;
  append(panel, panelHead(machine, look, data));

  if (data) append(panel, graphRow(machine, data), columns(data, hostCheck, now));
  else append(panel, element('p', 'panel-line', whyNoReport(machine, hostCheck, look)), dataList(machineFacts(machine, check, view, now)));

  append(panel, taskGroups(machine, check, view), plannedRestart(machine, hostCheck, data, view, now));

  const reportedAt = latestEvidence(hostCheck) || latestEvidence(check);
  if (reportedAt) append(panel, append(element('p', 'note'), element('span', '', 'Last report '), observedTime(reportedAt, now)));
  if (hostCheck) append(panel, checkedLine(hostCheck, now));
  return panel;
}

// The laptop can be reached by its agent's report alone.
function panelLook(machine, check, hostCheck, data, now) {
  const usesHostCheck = machine.id === LAPTOP && hostCheck?.display_state === 'online';
  const look = machineLook(machine, usesHostCheck ? hostCheck : check, now);
  const hasFullDisk = look.look === 'on' && hotDisks(data).length > 0;
  return hasFullDisk ? {...look, ...DISK_FULL_LOOK} : look;
}

function panelHead(machine, look, data) {
  const label = element('span', `label${look.look === 'warn' ? ' problem' : ''}`, look.label);
  const name = append(element('div', 'mpanel-name'), element('h3', '', machine.name), label);
  const head = append(element('div', 'mpanel-head'), drawing(machine.icon), name);
  if (!data) return head;

  return append(head, spread('span', 'label mpanel-meta', [
    isNumber(data.uptime_s) ? `Up ${duration(data.uptime_s)}` : '',
    data.boot_at ? `Booted ${dayAndTime(data.boot_at)}` : '',
    isNumber(data.cores) ? `${data.cores} cores` : '',
    isNumber(data.memory_total_bytes) ? bytes(data.memory_total_bytes) : ''
  ]));
}

function graphRow(machine, data) {
  return append(element('div', 'graphs'), GRAPHS.map(spec => graph(machine.id, spec, data.history)));
}

function columns(data, hostCheck, now) {
  const isStale = hostCheck?.display_state === 'stale';
  const disks = append(element('div', 'mpanel-col'),
    element('span', 'label', 'Disks'),
    listOf(data.disks).length > 0 ? diskRings(data.disks, isStale) : element('p', 'note', 'No disks reported.'),
    fullDisksNote(data));
  const state = append(element('div', 'mpanel-col'),
    element('span', 'label', 'State'),
    idleLine(data.idle, now),
    updatesLine(data.updates, now),
    serviceChips(data.services));
  return append(element('div', 'mpanel-cols'), disks, state);
}

function fullDisksNote(data) {
  const fullDisks = hotDisks(data);
  if (fullDisks.length === 0) return null;

  const names = fullDisks.map(disk => disk.mount).join(', ');
  return element('p', 'note problem', `More than ${DISK_ALERT}% full: ${names}`);
}

function idleLine(idle, now) {
  if (!idle || typeof idle !== 'object') return null;

  const parts = [idleModeText(idle)];
  const keptAwakeUntil = timestamp(idle.inhibit_until);
  if (Number.isFinite(keptAwakeUntil) && keptAwakeUntil > now) parts.push(`kept awake until ${clockTime(keptAwakeUntil)} Bogotá`);

  const allReasons = Array.isArray(idle.reasons) ? idle.reasons : [];
  const reasons = allReasons.filter(reason => typeof reason === 'string').slice(0, MOST_REASONS);
  if (reasons.length > 0) parts.push(`busy: ${reasons.join(', ')}`);
  else if (idle.awake_since) parts.push(`awake ${relativeTime(idle.awake_since, now).replace(' ago', '')}`);
  return element('p', 'panel-line', parts.join(', '));
}

function idleModeText(idle) {
  const actions = {poweroff: 'Powers off when idle', suspend: 'Sleeps when idle'};
  const action = actions[idle.action] || 'Idle action unknown';
  if (idle.mode === 'enforce') return action;
  if (idle.mode === 'observe') return `${action} (watch only)`;
  return 'Automatic sleep is off';
}

function updatesLine(updates, now) {
  if (!updates || typeof updates !== 'object') return null;
  if (updates.private) return element('p', 'panel-line', 'Updates private');

  const {pending, checked_at: checkedAt, last_upgrade_at: upgradedAt} = updates;
  const parts = [isNumber(pending) ? `${pending} update${pending === 1 ? '' : 's'} pending` : 'Updates unknown'];
  if (checkedAt) parts.push(`checked ${relativeTime(checkedAt, now)}`);
  if (upgradedAt) parts.push(`last upgrade ${relativeTime(upgradedAt, now)}`);
  return element('p', `panel-line${pending > MANY_UPDATES ? ' problem' : ''}`, parts.join(', '));
}

function serviceChips(services) {
  const chips = entriesOf(services).map(([name, isUp]) =>
    append(element('span', 'chip'), light(isUp ? 'on' : 'warn'), element('span', '', name)));
  return chips.length > 0 ? append(element('p', 'panel-line chips'), chips) : null;
}

function whyNoReport(machine, hostCheck, look) {
  if (!hostCheck) return hasTasks(machine.id) ? 'The agent on this machine is not set up yet.' : machine.role;
  if (look.look === 'off') return `${machine.name} is off, so it has no live report. Wake it to see its graphs.`;
  return hostCheck.summary || 'No report from this machine.';
}

// What is known about a machine whose agent sends no report.
function machineFacts(machine, check, view, now) {
  const facts = [];
  if (machine.id === 'spark') facts.push(...sparkFacts(view));
  else if (machine.id !== 'ark') facts.push(...connectionFacts(machine, check?.data || {}));

  const minecraft = find(view, 'minecraft');
  if (machine.id === 'atlas' && minecraft) facts.push(['Minecraft', minecraftText(minecraft)]);
  if (check) facts.push(['Last answer', relativeTime(check.last_success, now)]);
  return facts;
}

function sparkFacts(view) {
  const spark = find(view, 'spark')?.data || {};
  return [
    ['Firmware', titleCase(spark.version) || '—'],
    ['Relay', eitherWord(spark.relay_ok, 'OK', 'Failing', '—')]
  ];
}

function connectionFacts(machine, data) {
  const tailscale = ['Tailscale', eitherWord(data.tailscale_online, 'Online', 'Offline', 'Unknown')];
  if (machine.plan === 'roams') return [tailscale];

  const ssh = data.ssh_reachable === 'private' ? 'Private' : eitherWord(data.ssh_reachable, 'Answers', 'No answer', 'Unknown');
  return [tailscale, ['SSH', ssh]];
}

function minecraftText(minecraft) {
  if (minecraft.display_state !== 'online') return titleCase(minecraft.display_state);

  const players = playerText(minecraft.data);
  return players ? `Running, ${players} players` : 'Running';
}

function taskGroups(machine, check, view) {
  if (!hasTasks(machine.id)) return null;

  const groups = taskGroupsOf(machine.id, check).map(([title, names]) => taskGroup(title, names, view));
  return append(element('div', 'task-groups'), groups);
}

function plannedRestart(machine, hostCheck, data, view, now) {
  const restartAt = data?.updates?.reboot_at;
  const isLive = !fromSaved && !unreachable && hostCheck?.display_state === 'online';
  const isPlanned = restartAt && Date.parse(restartAt) > now;
  if (!isLive || !isPlanned) return null;

  return append(element('div', 'control'),
    element('p', 'panel-line problem', `Automatic restart scheduled for ${dayAndTime(restartAt)}.`),
    taskNode(`${machine.id}.cancel-update-reboot`, view));
}
