// The Checks section: every check with all it reports, and the filters above the list.
import {append, byId, dataList, element, replaceContent} from './dom.js';
import {currentView, snapshot} from './feed.js';
import {duration, fullTime, titleCase, valueText} from './format.js';
import {badge, checkLink, checkTarget, dataTree, emptyText, observedTime} from './parts.js';
import {isPrivate, viewNow} from './public-copy.js';
import {matchesCheck} from './state.js';
import {entriesOf, isNumber} from './values.js';

export function renderChecks(checks, now) {
  const search = byId('check-search').value;
  const state = byId('state-filter').value;
  const openIds = new Set(openChecks().map(node => node.id));

  const openGroups = new Set(dataGroups(byId('diagnostic-content')).filter(group => group.open).map(group => group.dataset.path));

  const rows = checks
    .filter(check => matchesCheck(check, search, state))
    .map(check => checkRow(check, checks, openIds, now));
  for (const group of rows.flatMap(dataGroups)) group.open = openGroups.has(group.dataset.path);
  const nothing = checks.length > 0 ? 'No checks match these filters.' : 'Not reported yet.';
  replaceContent('diagnostic-content', rows.length > 0 ? rows : emptyText(nothing));
}

function dataGroups(node) {
  return [...node.querySelectorAll('details.data-group')];
}

function openChecks() {
  return [...byId('diagnostic-content').querySelectorAll('details.diagnostic[open]')];
}

// Opens one check. When the filters hide it, they are cleared first.
export function revealCheck(id) {
  if (!byId(id) && snapshot) {
    byId('check-search').value = '';
    byId('state-filter').value = 'all';
    renderChecks(currentView().checks, viewNow());
  }

  const target = byId(id);
  if (!target?.matches('details.diagnostic')) return;
  target.open = true;
  target.scrollIntoView({block: 'start'});
  target.querySelector('summary')?.focus({preventScroll: true});
}

function checkRow(check, allChecks, openIds, now) {
  const row = element('details', 'diagnostic');
  row.id = checkTarget(check);
  row.open = openIds.has(row.id);

  const body = append(element('div', 'diagnostic-body'),
    element('p', '', check.summary || 'No summary provided.'),
    element('p', 'note', check.explanation || 'No explanation supplied.'),
    dataList(checkFacts(check)),
    problemNotes(check),
    element('h4', 'label', 'Depends on'), dependencyLinks(check, allChecks),
    element('h4', 'label', 'Reported data'), reportedData(check));
  return append(row, summaryLine(check, now), body);
}

function summaryLine(check, now) {
  const summary = element('summary');
  summary.dataset.focusKey = `summary-${check.id}`;

  const kind = check.kind === 'ssh' ? 'SSH' : titleCase(check.kind);
  const age = isPrivate(check) ? null : observedTime(check.checked_at, now);
  return append(summary,
    element('span', 'diagnostic-name', check.name),
    element('span', 'label diagnostic-kind', kind),
    badge(check.display_state, isPrivate(check) ? 'Private' : ''),
    append(element('span', 'label diagnostic-age'), age));
}

function checkFacts(check) {
  return [
    ['Check ID', check.id],
    ['Shown as', titleCase(check.display_state)],
    ['Last reported state', titleCase(check.state)],
    ['Last known state', titleCase(check.last_known_state || 'unknown')],
    ['Last check', fullTime(check.checked_at)],
    ['Last success', fullTime(check.last_success)],
    ['Source time', fullTime(check.source_time)],
    ['Duration', `${valueText(check.duration_ms)} ms`],
    ['Stale after', isNumber(check.stale_after_seconds) ? duration(check.stale_after_seconds) : 'Unknown']
  ];
}

function problemNotes(check) {
  const notes = [];
  if (check.display_state === 'stale') notes.push('Kept for context. These readings are too old to show current health.');
  if (check.error) notes.push(errorText(check.error));
  return notes.map(text => element('p', 'note problem', text));
}

function errorText(error) {
  const category = titleCase(error.category || 'unknown');
  const message = error.message || 'Check failed without a detailed error.';
  const advice = error.retryable ? 'It will be retried.' : 'Check the configuration.';
  return `${category}: ${message} ${advice}`;
}

function dependencyLinks(check, allChecks) {
  const links = (check.depends_on || []).map(id => {
    const source = allChecks.find(item => item.id === id);
    if (!source) return element('span', '', `${id} (unknown)`);
    return checkLink(source, `${source.name} (${titleCase(source.display_state)})`);
  });
  return links.length > 0 ? append(element('div', 'dependency-links'), links) : element('p', 'note', 'Nothing.');
}

function reportedData(check) {
  return entriesOf(check.data).length > 0 ? dataTree(check.data, check.id) : element('p', 'note', 'None.');
}
