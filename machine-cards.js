// The machine cards on the Overview. Each is built once and then updated in place, so that it keeps
// its focus and its animations keep running.
import {announce, append, button, byId, element, replaceChildren, spreadItems} from './dom.js';
import {drawing} from './drawings.js';
import {eitherWord, percentText} from './format.js';
import {mainPowerTask} from './machine-tasks.js';
import {DISK_FULL_LOOK, hotDisks, machineLook} from './machines.js';
import {makeInert, publicCopy} from './public-copy.js';
import {syncing} from './state.js';
import {resultLine, taskNode} from './task-buttons.js';
import {canWakeDirectly, jobs, resultIsRecent} from './tasks.js';
import {isNumber} from './values.js';
import {find, findById, hostData, presentMachines} from './view.js';

const cards = new Map(); // machine id -> the parts of its card that change
const COPIED_SHOWN_MS = 1_600;

// Returns the group each machine belongs to (on, off, needs, ...), for the headline of the page.
export function renderMachines(view, now) {
  const container = byId('device-cards');
  if (cards.size === 0) container.replaceChildren();

  return presentMachines(view).map(machine => {
    if (!cards.has(machine.id)) {
      const built = buildCard(machine);
      cards.set(machine.id, built);
      container.append(built.card);
    }
    return updateCard(cards.get(machine.id), machine, view, now);
  });
}

function buildCard(machine) {
  const card = element('div', 'machine');
  card.id = `machine-${machine.id}`;
  card.dataset.state = 'unknown';

  const openLink = linkToPanel(machine);
  const stateLabel = element('span', 'label state-label');
  const stats = element('p', 'card-stats spread');
  const alert = element('p', 'card-alert problem');
  alert.hidden = true;
  const task = element('div', 'card-task');

  const name = append(element('div', 'card-name'), append(element('h3'), openLink), stateLabel);
  const top = append(element('div', 'card-top'), drawing(machine.icon), name);
  append(card, top, stats, alert, task, machine.ssh ? sshActions(machine) : null);

  // A click anywhere on the card opens the panel (owner, 2026-12-22). The name is the link for
  // keyboards and screen readers.
  card.addEventListener('click', event => {
    const isOnControl = event?.target?.closest?.('button, a, .card-task, .actions');
    const isSelectingText = String(window.getSelection?.() || '') !== '';
    if (!isOnControl && !isSelectingText) openLink.click();
  });
  return {card, stateLabel, stats, alert, task};
}

function linkToPanel(machine) {
  const link = element('a', 'open-link', machine.name);
  link.href = `#panel-${machine.id}`;
  link.dataset.focusKey = `open-${machine.id}`;
  link.setAttribute('aria-label', `${machine.name} details in Machines`);
  return link;
}

function sshActions(machine) {
  const link = element('a', 'ssh-link', 'ssh://');
  link.href = `ssh://${machine.ssh}`;
  link.title = `Open ${machine.name} in your SSH app`;
  if (publicCopy) makeInert(link);

  return append(element('div', 'actions'), copyButton(machine), link);
}

// The label stays short so that the buttons of every card fit on one row. The full command is in
// the tooltip and the spoken name.
function copyButton(machine) {
  const command = `ssh ${machine.ssh}`;
  const copy = button('Copy ssh', 'btn small copy', `copy-${machine.id}`, async () => {
    await copyCommand(copy, command);
    setTimeout(() => { copy.textContent = 'Copy ssh'; }, COPIED_SHOWN_MS);
  });
  copy.title = publicCopy ? 'Read-only copy' : `Copies "${command}"`;
  copy.setAttribute('aria-label', publicCopy ? 'Copy ssh' : `Copy ${command}`);
  return copy;
}

async function copyCommand(copy, command) {
  if (publicCopy) {
    copy.textContent = 'Read-only';
    announce('Read-only');
    return;
  }

  const isCopied = await copyText(command);
  copy.textContent = isCopied ? 'Copied' : 'Copy failed';
  announce(isCopied ? `Copied: ${command}` : `Could not copy. The command is: ${command}`);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyThroughSelection(text);
  }
}

// The older way, for browsers that refuse the clipboard.
function copyThroughSelection(text) {
  try {
    const area = element('textarea', 'sr-only');
    area.value = text;
    area.setAttribute('readonly', '');
    document.body.append(area);
    area.select();
    const isCopied = document.execCommand('copy');
    area.remove();
    return isCopied;
  } catch {
    return false;
  }
}

function updateCard(parts, machine, view, now) {
  const check = findById(view, machine.id);
  const plainLook = machineLook(machine, check, now);
  const fullDisks = plainLook.look === 'on' ? hotDisks(hostData(view, machine.id)) : [];
  const look = fullDisks.length > 0 ? {...plainLook, ...DISK_FULL_LOOK} : plainLook;
  const isSyncing = machine.id === 'ark' && look.look === 'on' && syncing(find(view, 'syncthing'));

  // Writing the same state again would restart the drawing's animation.
  if (parts.card.dataset.state !== look.look) parts.card.dataset.state = look.look;
  if (isSyncing) parts.card.dataset.sync = '';
  else delete parts.card.dataset.sync;

  parts.stateLabel.textContent = isSyncing ? 'On, syncing' : look.label;
  parts.stats.replaceChildren(...spreadItems(cardStats(machine, view, check)));
  parts.alert.textContent = fullDisks.map(disk => `${disk.mount} is ${Math.round(disk.used_percent)}% full`).join(', ');
  parts.alert.hidden = fullDisks.length === 0;
  updateCardTask(parts.task, machine, view, check, now);
  return look.group;
}

function cardStats(machine, view, check) {
  const host = hostData(view, machine.id);
  if (host) {
    const temperature = isNumber(host.temperature_c) ? `${Math.round(host.temperature_c)}°C` : '';
    return [`CPU ${percentText(host.cpu_percent)}`, `RAM ${percentText(host.memory_used_percent)}`, temperature];
  }

  if (machine.id === 'ark') {
    const ark = find(view, 'ark')?.data || {};
    return [`RAM ${percentText(ark.memory_used_percent)}`, `Disk ${percentText(ark.disk_used_percent)}`];
  }

  if (machine.id === 'spark') {
    const version = find(view, 'spark')?.data?.version;
    return version ? [`Firmware ${version}`] : [];
  }

  const data = check?.data || {};
  const answersSsh = machine.plan !== 'roams' && data.ssh_reachable === true;
  return [
    eitherWord(data.tailscale_online, 'Tailscale online', 'Tailscale offline', ''),
    answersSsh ? 'SSH answers' : ''
  ];
}

// The result of a wake stays on the card for a while, also when the machine is on and the card
// offers Sleep again.
function updateCardTask(container, machine, view, check, now) {
  const wakeTask = `${machine.id}.wake`;
  const wakeJob = jobs.get(wakeTask);
  const task = wakeJob?.phase === 'running' ? wakeTask : mainPowerTask(machine.id, check, canWakeDirectly(machine.id));

  const label = task?.endsWith('.wake') ? `Wake ${machine.name}` : undefined;
  replaceChildren(container, task ? taskNode(task, view, {compact: true, label}) : null);
  if (task !== wakeTask && wakeJob?.finished && resultIsRecent(wakeJob, now)) {
    append(container, resultLine(wakeJob));
  }
}
