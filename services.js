// The Services section: Gatus, Netdata, Forgejo and Spark here, Minecraft and the network beside it.
import {append, dataList, element, replaceContent} from './dom.js';
import {snapshot} from './feed.js';
import {bytes, duration, eitherWord, relativeTime, timestamp, titleCase, valueText} from './format.js';
import {renderMinecraft} from './minecraft.js';
import {renderCertificates, renderInternet, renderTailscale} from './network.js';
import {checkedLine, emptyText, light, lookOf, setToolState} from './parts.js';
import {isPrivate} from './public-copy.js';
import {stateName} from './state.js';
import {taskGroup} from './task-buttons.js';
import {isNumber, listOf} from './values.js';
import {find, hostData} from './view.js';

const HIGH_PERCENT = 90;
const MOST_RUNS = 2;
const MOST_COMMITS = 4;
const SHORT_SHA = 8;

export function renderServices(view, now) {
  renderGatus(view, now);
  renderNetdata(view, now);
  renderMinecraft(view, now);
  renderTailscale(view, now);
  renderInternet(view, now);
  renderForgejo(view, now);
  renderCertificates(view, now);
  renderSpark(view, now);
}

function renderGatus(view, now) {
  const gatus = find(view, 'gatus');
  setToolState('gatus-tool-state', gatus);
  if (!gatus) {
    replaceContent('service-content', emptyText('Not checked yet.'));
    return;
  }

  const isStale = gatus.display_state === 'stale';
  const rows = listOf(gatus.data?.services || gatus.data?.checks).map(service => serviceRow(service, isStale));
  replaceContent('service-content', [
    rows.length > 0 ? append(element('ul', 'services'), rows) : emptyText('No service observations available.'),
    taskGroup('Tasks', ['ark.restart-gatus'], view),
    checkedLine(gatus, now)
  ]);
}

function serviceRow(service, isStale) {
  const passed = isNumber(service.checks)
    ? `${valueText(service.successes)}/${valueText(service.checks)}`
    : titleCase(service.state);
  return append(element('li', 'service'),
    light(isStale ? 'unknown' : serviceLook(service)),
    element('span', '', service.name || 'Unnamed service'),
    element('span', 'label', passed));
}

function serviceLook(service) {
  const looks = {online: 'on', stopped: 'off'};
  return looks[stateName(service.state)] || 'warn';
}

function renderNetdata(view, now) {
  const netdata = find(view, 'netdata');
  const ark = find(view, 'ark');
  setToolState('netdata-tool-state', netdata);
  if (!netdata && !ark) {
    replaceContent('netdata-content', emptyText('Not checked yet.'));
    return;
  }

  const stats = [
    ['CPU', netdata?.data?.cpu_percent ?? hostData(view, 'ark')?.cpu_percent],
    ['RAM', netdata?.data?.memory_used_percent ?? ark?.data?.memory_used_percent],
    ['Disk', ark?.data?.disk_used_percent]
  ];
  replaceContent('netdata-content', [
    append(element('div', 'stats'), stats.map(([name, value]) => statNode(name, value))),
    ark?.data ? element('p', 'note', loadText(ark.data)) : null,
    snapshot?.started_at ? element('p', 'note', `Dashboard up ${upTime(snapshot.started_at, now)}`) : null,
    taskGroup('Tasks', ['ark.restart-netdata'], view),
    netdata ? checkedLine(netdata, now) : null
  ]);
}

function statNode(name, value) {
  const isHigh = isNumber(value) && value >= HIGH_PERCENT;
  return append(element('div', `stat${isHigh ? ' warn' : ''}`),
    element('span', 'label', name),
    element('strong', '', isNumber(value) ? `${value.toFixed(1)}%` : '—'));
}

function loadText(ark) {
  const loads = [ark.cpu_load_1m, ark.cpu_load_5m, ark.cpu_load_15m];
  const text = loads.map(load => isNumber(load) ? load.toFixed(2) : '—').join(' / ');
  const free = isNumber(ark.disk_free_bytes) ? `, ${bytes(ark.disk_free_bytes)} free` : '';
  return `Load 1 / 5 / 15 min: ${text}${free}`;
}

function upTime(startedAt, now) {
  return duration(Math.max(0, now - timestamp(startedAt)) / 1000);
}

function renderForgejo(view, now) {
  const forgejo = find(view, 'forgejo');
  if (!forgejo) {
    replaceContent('forgejo-content', emptyText('Forgejo is not set up.'));
    return;
  }
  if (isPrivate(forgejo)) {
    replaceContent('forgejo-content', emptyText('Private'));
    return;
  }

  const isOnline = forgejo.display_state === 'online';
  const repositories = listOf(forgejo.data?.repos).map(repository => repositoryNode(repository, now));
  replaceContent('forgejo-content', [
    isOnline ? null : element('b', 'fig-line problem', forgejo.summary || titleCase(forgejo.display_state)),
    ...(repositories.length > 0 ? repositories : [emptyText('No repositories reported.')]),
    checkedLine(forgejo, now)
  ]);
}

function repositoryNode(repository, now) {
  const runs = listOf(repository.ci).slice(0, MOST_RUNS).map(run => runRow(run, now));
  const commits = listOf(repository.commits).slice(0, MOST_COMMITS).map(commit => commitRow(commit, now));
  return append(element('div', 'repo'),
    element('b', '', String(repository.repo || 'Repository')),
    append(element('ul', 'commits'), runs, commits));
}

function runRow(run, now) {
  return append(element('li', 'commit'),
    light(runLook(run.status)),
    element('span', '', `${run.name || 'CI'}: ${run.title || ''}`),
    element('span', 'label', `${titleCase(run.status || '?')}, ${relativeTime(run.at, now)}`));
}

function runLook(status) {
  if (status === 'success') return 'on';
  return ['running', 'waiting', 'queued'].includes(status) ? 'idle' : 'warn';
}

function commitRow(commit, now) {
  return append(element('li', 'commit'),
    element('code', 'sha', String(commit.sha || '').slice(0, SHORT_SHA)),
    element('span', '', commit.title || ''),
    element('span', 'label', relativeTime(commit.at, now)));
}

function renderSpark(view, now) {
  const spark = find(view, 'spark');
  if (!spark) {
    replaceContent('spark-content', emptyText('Not checked yet.'));
    return;
  }

  const isOnline = spark.display_state === 'online';
  const text = isOnline ? 'Answering signed requests' : spark.summary || titleCase(spark.display_state);
  replaceContent('spark-content', [
    append(element('div', 'state'), light(lookOf(spark.display_state)), element('b', 'fig-line', text)),
    dataList(sparkFacts(spark.data || {})),
    element('p', 'note', 'Wake buttons are on the Atlas and Powerstation cards.'),
    checkedLine(spark, now)
  ]);
}

function sparkFacts(data) {
  const relayFailure = `Failing (${valueText(data.relay_errors)} errors)`;
  const wifi = `${data.wifi_rssi} dBm, ${valueText(data.wifi_drops)} drops`;
  return [
    ['Firmware', titleCase(data.version) || '—'],
    ['Up', isNumber(data.uptime_s) ? duration(data.uptime_s) : '—'],
    ['Clock synced', eitherWord(data.ntp_synced, 'Yes', 'No', '—')],
    ['Relay', eitherWord(data.relay_ok, 'OK', relayFailure, '—')],
    ['Wi-Fi', isNumber(data.wifi_rssi) ? wifi : '—'],
    ['Wakes waiting', valueText(data.pending_wakes)]
  ];
}
