// The service tiles on the Overview: one light, one line and at most one task for each service.
import {isBackupTooOld} from './backups.js';
import {append, element, replaceContent} from './dom.js';
import {eitherWord, playerText, relativeTime, timestamp, titleCase, valueText} from './format.js';
import {exitNodeTask, expiresSoon, isExpired, noExitNodeFact} from './network.js';
import {light, lookOf} from './parts.js';
import {isPrivate} from './public-copy.js';
import {folderNames, upToDate} from './sync.js';
import {taskNode} from './task-buttons.js';
import {isNumber, listOf} from './values.js';
import {find} from './view.js';

const TO_STORAGE = {to: 'storage', text: 'Sync & backups'};
const TO_SERVICES = {to: 'services', text: 'Services'};
const TO_DIAGNOSIS = {to: 'minecraft-diagnosis', text: 'Why is Minecraft offline?'};

export function renderTiles(view, now) {
  const tiles = [
    syncTile(find(view, 'syncthing')),
    backupTile(find(view, 'backup'), now),
    minecraftTile(find(view, 'minecraft')),
    internetTile(find(view, 'internet')),
    tailscaleTile(find(view, 'tailscale')),
    ciTile(find(view, 'forgejo'), now),
    certificateTile(find(view, 'certificates'), now),
    sparkTile(find(view, 'spark'))
  ];
  replaceContent('tiles', tiles.filter(Boolean).map(tile => drawTile(tile, view)));
}

function drawTile({id, title, look, line, note, task, link}, view) {
  const node = element('article', 'fig tile');
  node.id = `tile-${id}`;
  node.dataset.state = look;

  const linkNode = element('a', 'panel-link tile-link', link.text);
  linkNode.href = `#${link.to}`;
  return append(node,
    append(element('div', 'tile-head'), light(look), element('h3', '', title)),
    element('b', `tile-line${look === 'warn' ? ' problem' : ''}`, line),
    note ? element('p', 'note', note) : null,
    task ? taskNode(task, view, {compact: true}) : null,
    linkNode);
}

function syncTile(sync) {
  if (!sync) return null;

  const connections = sync.data?.connections;
  return {
    id: 'sync',
    title: 'Sync',
    look: lookOf(sync.display_state),
    line: syncLine(sync),
    note: connections ? `${valueText(connections.connected)} of ${valueText(connections.total)} peers connected` : '',
    task: 'syncthing.rescan',
    link: TO_STORAGE
  };
}

function syncLine(sync) {
  if (sync.display_state !== 'online') return titleCase(sync.display_state);

  const folders = listOf(sync.data?.folders);
  const busy = folders.filter(folder => folder.state === 'syncing' || Number(folder.need_items) > 0);
  return busy.length > 0 ? `Syncing ${folderNames(busy)}` : upToDate(folders);
}

function backupTile(backup, now) {
  const tile = {id: 'backups', title: 'Backups', link: TO_STORAGE};
  if (!backup) return {...tile, look: 'unknown', line: 'Project pending'};

  const times = listOf(backup.data?.backups).map(job => timestamp(job.last_success_at)).filter(Number.isFinite);
  const newest = times.length > 0 ? new Date(Math.max(...times)).toISOString() : null;
  const line = newest ? `Last backup ${relativeTime(newest, now)}` : 'No backup recorded';
  return {...tile, look: isBackupTooOld(backup) ? 'warn' : lookOf(backup.display_state), line};
}

function minecraftTile(minecraft) {
  if (!minecraft) return null;

  const isRunning = minecraft.display_state === 'online';
  const isOnAtlas = minecraft.data?.host === 'atlas';
  const words = isRunning ? 'Running' : titleCase(minecraft.display_state);
  return {
    id: 'minecraft',
    title: 'Minecraft',
    look: lookOf(minecraft.display_state),
    line: `${words} on ${isOnAtlas ? 'Atlas' : 'Ark'}`,
    note: minecraftNote(minecraft, isRunning, isOnAtlas),
    task: `${isOnAtlas ? 'atlas.minecraft-' : 'minecraft.'}${isRunning ? 'stop' : 'start'}`,
    link: isRunning ? TO_SERVICES : TO_DIAGNOSIS
  };
}

function minecraftNote(minecraft, isRunning, isOnAtlas) {
  if (isRunning) return `Players ${playerText(minecraft.data) || 'unknown'}`;
  return isOnAtlas && minecraft.data?.atlas_online === false ? 'Atlas is offline' : '';
}

function internetTile(internet) {
  if (!internet) return null;

  // A failed check can still carry the numbers of the reading before it.
  const isOnline = internet.display_state === 'online';
  const {latency_ms: latency, target} = internet.data || {};
  return {
    id: 'internet',
    title: 'Internet',
    look: lookOf(internet.display_state),
    line: isOnline ? `${valueText(latency)} ms` : titleCase(internet.display_state),
    note: target ? `to ${target}` : '',
    task: 'ark.speed-test',
    link: TO_SERVICES
  };
}

function tailscaleTile(tailscale) {
  if (!tailscale) return null;

  const isOnline = tailscale.display_state === 'online';
  const {peers_online: online, peers_total: total, self_offers_exit_node: offersExit} = tailscale.data || {};
  return {
    id: 'tailscale',
    title: 'Tailscale',
    look: lookOf(tailscale.display_state),
    line: isOnline && isNumber(total) ? `${valueText(online)} of ${total} peers online` : titleCase(tailscale.display_state),
    note: eitherWord(offersExit, 'Ark offers an exit node', 'Ark is not an exit node', noExitNodeFact(tailscale)),
    task: exitNodeTask(tailscale),
    link: TO_SERVICES
  };
}

function ciTile(forgejo, now) {
  if (!forgejo) return null;

  const tile = {id: 'forgejo', title: 'CI', look: lookOf(forgejo.display_state), link: TO_SERVICES};
  const run = newestRun(forgejo);
  if (run) return {...tile, line: runText(run), note: relativeTime(run.at, now)};
  if (isPrivate(forgejo)) return {...tile, line: 'Private'};
  return {...tile, line: titleCase(forgejo.display_state), note: forgejo.summary};
}

function newestRun(forgejo) {
  const runs = listOf(forgejo.data?.repos).flatMap(repo => listOf(repo.ci));
  return runs.sort((a, b) => timestamp(b.at) - timestamp(a.at))[0];
}

function runText(run) {
  const result = run.status === 'success' ? 'passed' : run.status || 'ran';
  return `${run.name || 'CI'} ${result}`;
}

function certificateTile(certificates, now) {
  if (!certificates) return null;

  const tile = {id: 'certs', title: 'Certificates', look: lookOf(certificates.display_state), link: TO_SERVICES};
  const readable = listOf(certificates.data?.certificates).filter(certificate => isNumber(certificate.days_left));
  const soonest = readable.sort((a, b) => a.days_left - b.days_left)[0];
  if (!soonest) return {...tile, line: isPrivate(certificates) ? 'Private' : titleCase(certificates.display_state)};

  return {
    ...tile,
    look: expiresSoon(soonest) ? 'warn' : tile.look,
    line: isExpired(soonest, now) ? 'Certificate expired' : `Next expiry in ${soonest.days_left} days`,
    note: String(soonest.target).split('.')[0]
  };
}

function sparkTile(spark) {
  if (!spark) return null;

  return {
    id: 'spark',
    title: 'Spark',
    look: lookOf(spark.display_state),
    line: spark.display_state === 'online' ? 'Answering' : titleCase(spark.display_state),
    note: sparkNote(spark.data),
    link: TO_SERVICES
  };
}

function sparkNote(data) {
  if (data?.relay_ok === false) return 'Relay failing';
  return data?.version ? `Firmware ${data.version}` : '';
}
