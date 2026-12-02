// Minecraft in the Services section: its state and tasks, and the steps a player's connection takes.
import {append, dataList, element, replaceContent} from './dom.js';
import {eitherWord, playerText, timestamp, titleCase} from './format.js';
import {checkedLine, emptyText, light, lookOf, observedTime} from './parts.js';
import {taskGroup} from './task-buttons.js';
import {listOf} from './values.js';
import {find, findById, latestEvidence} from './view.js';

const PLAYIT_SERVICE = 'Minecraft through Playit';
const NOT_CURRENT = ['stale', 'unknown', 'untested'];
const DEFAULT_STALE_AFTER_S = 45;

export function renderMinecraft(view, now) {
  const minecraft = find(view, 'minecraft');
  renderDiagnosis(view, minecraft, now);
  if (!minecraft) {
    replaceContent('minecraft-content', emptyText('Not checked yet.'));
    return;
  }

  const isRunning = minecraft.display_state === 'online';
  const isOnAtlas = minecraft.data?.host === 'atlas';
  const words = isRunning ? 'Running' : titleCase(minecraft.display_state);
  const headline = element('b', 'fig-line', `${words} on ${isOnAtlas ? 'Atlas' : 'Ark'}`);
  const players = [['Players connected', playerText(minecraft.data) || 'Unavailable']];

  replaceContent('minecraft-content', [
    append(element('div', 'state'), light(lookOf(minecraft.display_state)), headline),
    element('p', 'note', minecraft.summary || ''),
    isRunning ? dataList(players) : null,
    panelLink(minecraft.data?.panel_url),
    taskGroup('Tasks', taskNames(isRunning, isOnAtlas), view),
    element('p', 'note', 'An empty server stops itself after one hour.'),
    checkedLine(minecraft, now)
  ]);
}

// Only a plain https address becomes a link, whatever the report says.
function panelLink(address) {
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?\/$/i.test(address || '')) return null;

  const link = element('a', 'tool-link', 'Open the Minecraft panel');
  link.href = address;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function taskNames(isRunning, isOnAtlas) {
  const verb = isRunning ? 'stop' : 'start';
  return isOnAtlas ? [`atlas.minecraft-${verb}`, 'atlas.restart-playit'] : [`minecraft.${verb}`];
}

// The steps from the machine to the public address. The first broken one is where to look.
function renderDiagnosis(view, minecraft, now) {
  const steps = [
    ...(minecraft?.data?.host === 'atlas' ? atlasSteps(view) : []),
    serverStep(minecraft),
    playitStep(view, now)
  ];
  const broken = steps.find(step => ['off', 'warn'].includes(step.look));
  replaceContent('minecraft-check-path', [
    broken ? element('p', `note${broken.look === 'warn' ? ' problem' : ''}`, brokenText(broken)) : null,
    append(element('ol', 'diagnosis-steps'), steps.map(step => stepRow(step, now)))
  ]);
}

function atlasSteps(view) {
  return [
    peerStep(findById(view, 'atlas')),
    sshStep(findById(view, 'ssh-atlas')),
    {name: 'Proxmox container 7002', look: 'unknown', reason: 'Its state is not independently reported.'}
  ];
}

function peerStep(atlas) {
  const isCurrent = atlas && !NOT_CURRENT.includes(atlas.display_state);
  const isOnline = isCurrent ? atlas.data?.tailscale_online : null;
  return {
    name: 'Atlas on Tailscale',
    look: eitherWord(isOnline, 'on', 'off', 'unknown'),
    reason: eitherWord(isOnline, 'Atlas is connected.', 'Atlas is off or not connected.', 'No current peer reading.'),
    at: latestEvidence(atlas),
    brokenText: 'Atlas is off, so Minecraft cannot run. Wake Atlas first.'
  };
}

function sshStep(ssh) {
  const looks = {online: 'on', offline: 'warn', unreachable: 'warn', failed: 'warn'};
  const isStale = ssh?.display_state === 'stale';
  return {
    name: 'Atlas SSH',
    look: looks[ssh?.display_state] || 'unknown',
    reason: isStale ? 'SSH reading is stale.' : ssh?.summary || 'No independent SSH check available.',
    at: ssh?.checked_at
  };
}

function serverStep(minecraft) {
  const looks = {online: 'on', stopped: 'off', failed: 'warn', unreachable: 'warn'};
  const isStale = minecraft?.display_state === 'stale';
  return {
    name: 'Minecraft server',
    look: looks[minecraft?.display_state] || 'unknown',
    reason: isStale ? 'The Minecraft reading is stale.' : minecraft?.summary || 'No current server reading.',
    at: latestEvidence(minecraft)
  };
}

function playitStep(view, now) {
  const results = {
    online: ['on', 'The public check passed.'],
    stopped: ['off', 'The public check reports an expected stop.'],
    failed: ['warn', 'The public check failed.']
  };
  const gatus = find(view, 'gatus');
  const playit = listOf(gatus?.data?.services).find(service => service.name === PLAYIT_SERVICE);
  const isCurrent = isUsable(gatus, view) && isRecent(playit, gatus, now);
  const [look, reason] = (isCurrent && results[playit.state]) || ['unknown', 'No current public check.'];
  return {name: 'Public connection through Playit', look, reason, at: playit?.last_check_at};
}

function isUsable(gatus, view) {
  if (view.feedStale || !gatus || gatus.error) return false;
  return !['stale', 'disabled', 'untested'].includes(gatus.display_state);
}

function isRecent(service, gatus, now) {
  const age = now - timestamp(service?.last_check_at);
  return age <= (gatus.stale_after_seconds || DEFAULT_STALE_AFTER_S) * 1000;
}

function brokenText(step) {
  if (step.look === 'off' && step.brokenText) return step.brokenText;
  return `First reported interruption: ${step.name}`;
}

function stepRow(step, now) {
  const reading = step.at
    ? append(element('p', 'note'), element('span', '', 'Reading '), observedTime(step.at, now))
    : null;
  return append(element('li', 'diagnosis-step'),
    append(element('span', 'attention-name'), light(step.look), element('b', '', step.name)),
    element('p', 'note', step.reason),
    reading);
}
