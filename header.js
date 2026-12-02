// The top of the page and the marks in the sidebar: how things are, and how old the report is.
import {isBackupTooOld} from './backups.js';
import {announce, byId, element} from './dom.js';
import {feedError, fromSaved, isArkSilent, snapshot, unreachable} from './feed.js';
import {fullTime, relativeTime} from './format.js';
import {countsLine} from './machines.js';
import {light} from './parts.js';
import {publicCopy} from './public-copy.js';
import {ATTENTION} from './state.js';
import {runningTasks} from './tasks.js';
import {find} from './view.js';
import {showWake} from './wake-pairing.js';

const SERVICE_KINDS = ['gatus', 'netdata', 'minecraft', 'tailscale', 'internet', 'forgejo', 'certificates', 'spark'];

let lastAnnouncement = '';

// groups holds the group of each machine, as renderMachines returns them.
export function renderHeader(view, now, groups) {
  const needsYou = groups.includes('needs');
  const title = byId('overall-title');
  title.textContent = titleText(view, groups);
  title.className = snapshot && (view.feedStale || needsYou) ? 'problem' : '';
  byId('mode-label').textContent = modeText();

  const status = byId('feed-status');
  status.textContent = statusText(now);
  status.title = snapshot ? fullTime(snapshot.generated_at) : '';
  status.className = `label age${feedError || view.feedStale ? ' stale' : ''}`;

  // The wake button shows at once with a saved report: no waiting to learn that Ark sleeps.
  byId('asleep').hidden = !isArkSilent();
  showWake();

  const notice = noticeText(view);
  byId('connection-notice').textContent = notice;
  byId('connection-notice').hidden = !notice;
  announceChange(`${title.textContent}. ${notice}`, needsYou || notice !== '');
}

function titleText(view, groups) {
  if (!snapshot) return 'No report yet';
  if (view.feedStale) return 'Observations are stale';
  return groups.length > 0 ? countsLine(groups) : 'No machines reported';
}

function modeText() {
  if (publicCopy) return 'Read-only copy';
  return snapshot?.mode === 'controlled' ? 'Owner controls on' : 'Read-only';
}

function statusText(now) {
  if (feedError) return unreachable ? 'Ark unreachable' : 'Feed unavailable';
  if (fromSaved) return 'Checking Ark…';
  if (!snapshot) return 'Connecting…';

  // The public copy says how old its report really is.
  return `Updated ${relativeTime(snapshot.generated_at, publicCopy ? Date.now() : now)}`;
}

function noticeText(view) {
  if (!snapshot) return feedError || "Waiting for Ark's first report.";

  const reportedAt = fullTime(snapshot.generated_at);
  const sentences = [];
  if (feedError) {
    const source = fromSaved ? 'the last report saved on this device' : 'what Ark reported';
    sentences.push(feedError, `Showing ${source}, from ${reportedAt}.`);
  } else if (fromSaved) {
    sentences.push(`Showing the last report saved on this device, from ${reportedAt}, while Ark answers.`);
  }
  if (view.feedStale) sentences.push('This report is old. Current states are unknown.');
  return sentences.join(' ');
}

// Screen readers hear a change only when it matters, and never on top of a running task.
function announceChange(text, matters) {
  const isFirst = lastAnnouncement === '';
  if (text === lastAnnouncement || !(matters || isFirst)) return;

  if (runningTasks() === 0) announce(text);
  lastAnnouncement = text;
}

export function renderSidebar(view, groups) {
  const isBad = kind => ['failed', 'unreachable'].includes(find(view, kind)?.display_state);
  markSection('nav-machines', groups.includes('needs'));
  markSection('nav-storage', isBad('syncthing') || isBad('backup') || isBackupTooOld(find(view, 'backup')));
  markSection('nav-services', SERVICE_KINDS.some(isBad));

  const attention = view.checks.filter(check => ATTENTION.has(check.display_state)).length;
  markSection('nav-checks', attention > 0, attention > 0 ? String(attention) : '');

  const running = runningTasks();
  markSection('nav-activity', false, running > 0 ? `${running} running` : '');
}

// A mark is a text when there is one, else an amber light for a problem.
function markSection(id, isProblem, text = '') {
  const node = byId(id);
  if (!node) return;

  if (text) node.replaceChildren(element('span', `nav-count${isProblem ? ' problem' : ''}`, text));
  else if (isProblem) node.replaceChildren(light('warn'));
  else node.replaceChildren();
}
