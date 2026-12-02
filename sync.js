// Sync: Ark is the hub, and Powerstation and the laptop sync with it.
import {append, byId, element, replaceContent, setStyleVariable} from './dom.js';
import {drawing} from './drawings.js';
import {bytes, duration, relativeTime, timestamp, titleCase, valueText} from './format.js';
import {machineLook, MACHINES} from './machines.js';
import {checkedLine, emptyText, light} from './parts.js';
import {viewNow} from './public-copy.js';
import {syncing} from './state.js';
import {taskGroup} from './task-buttons.js';
import {isNumber, listOf} from './values.js';
import {find, findById} from './view.js';

const LONG_UNCHANGED_S = 3_600;
const SHORTEST_UNCHANGED_S = 60;

const CHAIN = [
  {id: 'powerstation', name: 'Powerstation'},
  {id: 'ark', name: 'Ark'},
  {id: 'cachyos-x8664', name: 'Laptop'}
];

// machine id -> its drawing, and the wire between it and Ark
const chainNodes = new Map();
const chainWires = new Map();

export function renderSync(view, now) {
  const sync = find(view, 'syncthing');
  renderChain(view, sync);
  if (!sync) {
    replaceContent('sync-content', emptyText('Not checked yet.'));
    return;
  }

  const folders = listOf(sync.data?.folders);
  const rows = folders.map((folder, index) => folderRow(folder, index, sync));
  replaceContent('sync-content', [
    element('b', `fig-line${sync.display_state === 'online' ? '' : ' problem'}`, headline(sync, folders, now)),
    rows.length > 0 ? append(element('ul', 'folders'), rows) : emptyText('No folder states available.'),
    missingCodingNote(sync, folders),
    peersNote(sync.data?.connections),
    taskGroup('Tasks', ['syncthing.rescan', 'ark.restart-syncthing'], view),
    checkedLine(sync, now)
  ]);
}

function renderChain(view, sync) {
  const chain = byId('sync-chain');
  if (chainNodes.size === 0) buildChain(chain);

  if (syncing(sync)) chain.dataset.sync = '';
  else delete chain.dataset.sync;

  for (const {id} of CHAIN) {
    const machine = MACHINES.find(item => item.id === id);
    const {look} = machineLook(machine, findById(view, id), viewNow());
    chainNodes.get(id).dataset.state = look;
    const wire = chainWires.get(id);
    if (wire) wire.dataset.live = String(look === 'on');
  }
}

function buildChain(chain) {
  const [left, hub, right] = CHAIN.map(({id, name}) => {
    const machine = MACHINES.find(item => item.id === id);
    const node = append(element('span', 'node'), drawing(machine.icon), element('b', '', name));
    chainNodes.set(id, node);
    return node;
  });
  const leftWire = wireNode();
  const rightWire = wireNode();
  leftWire.dataset.dir = 'left';
  chainWires.set(CHAIN[0].id, leftWire);
  chainWires.set(CHAIN[2].id, rightWire);

  chain.replaceChildren(left, leftWire, hub, rightWire, right);
  chain.dataset.open = 'false';
  chain.addEventListener('click', () => {
    chain.dataset.open = String(chain.dataset.open !== 'true');
  });
}

function wireNode() {
  const wire = append(element('span', 'wire'), element('i'), element('i'));
  wire.dataset.live = 'false';
  return wire;
}

function headline(sync, folders, now) {
  if (sync.display_state === 'stale') return `Last heard ${relativeTime(sync.last_success, now)}`;
  if (sync.display_state !== 'online') return sync.summary || titleCase(sync.display_state);

  const busy = folders.filter(folder => folderLook(folder).look === 'sync');
  if (busy.length > 0) return `Syncing ${folderNames(busy)}`;
  return `${folders.some(isPaused) ? '' : 'All '}${upToDate(folders)}`;
}

export function folderNames(folders) {
  return folders.map(folder => folder.label || folder.id).join(', ');
}

export function upToDate(folders) {
  const paused = folders.filter(isPaused).length;
  if (paused === 0) return `${folders.length} folders up to date`;
  return `${folders.length - paused} of ${folders.length} folders up to date, ${paused} paused`;
}

function isPaused(folder) {
  return folder.state === 'paused';
}

function folderRow(folder, index, sync) {
  const isStale = sync.display_state === 'stale';
  const {look, label} = isStale ? {look: 'stale', label: 'Stale'} : folderLook(folder);

  const name = element('span', 'folder-name', folder.label || folder.id || 'Unnamed folder');
  const row = element('li', 'folder');
  setStyleVariable(row, '--i', String(index));
  return append(row,
    append(element('span', 'folder-main'), light(look === 'sync' ? 'on' : look), name),
    element('span', `label folder-state${look === 'warn' ? ' problem' : ''}`, label),
    element('span', 'folder-size', bytes(folder.local_bytes)),
    isStale ? null : backlogNote(folder, sync));
}

function folderLook(folder) {
  const state = String(folder.state || 'unknown');
  if (Number(folder.errors) > 0 || ['error', 'failed'].includes(state)) {
    return {look: 'warn', label: `${valueText(folder.errors)} errors`};
  }
  if (state === 'syncing' || Number(folder.need_items) > 0) {
    return {look: 'sync', label: `Syncing, ${valueText(folder.need_items)} left`};
  }
  if (state === 'idle') return {look: 'on', label: 'Up to date'};
  return {look: 'unknown', label: titleCase(state)};
}

function backlogNote(folder, sync) {
  const hasBacklog = folder.need_items > 0 || folder.need_bytes > 0;
  if (!hasBacklog) return null;

  const unchanged = unchangedSeconds(folder, sync);
  const age = unchanged >= SHORTEST_UNCHANGED_S ? `, unchanged for at least ${duration(unchanged)}` : '';
  const problem = unchanged >= LONG_UNCHANGED_S ? ' problem' : '';
  return element('span', `note folder-backlog${problem}`, `${backlogText(folder)}${age}`);
}

export function backlogText(folder) {
  const parts = [];
  if (isNumber(folder.need_items)) parts.push(`${folder.need_items} item${folder.need_items === 1 ? '' : 's'} pending`);
  if (isNumber(folder.need_bytes)) parts.push(bytes(folder.need_bytes));
  return parts.join(', ');
}

// Not a number when the report does not say since when.
export function unchangedSeconds(folder, sync) {
  return (timestamp(sync.source_time) - timestamp(folder.backlog_unchanged_since)) / 1000;
}

function missingCodingNote(sync, folders) {
  const hasCoding = sync.data?.coding_present === true || folders.some(folder => folder.id === 'coding');
  if (folders.length === 0 || hasCoding) return null;
  return element('p', 'note problem', 'The coding folder is missing from this report.');
}

function peersNote(connections) {
  if (!connections) return null;
  return element('p', 'note', `Peers connected: ${valueText(connections.connected)} of ${valueText(connections.total)}`);
}
