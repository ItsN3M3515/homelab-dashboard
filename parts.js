// Pieces that several sections of the page share: lights, links to a check, times and data.
import {append, byId, dataList, element} from './dom.js';
import {fullTime, relativeTime, timestamp, titleCase, valueText} from './format.js';
import {stateName} from './state.js';
import {entriesOf} from './values.js';

const DEEPEST_DATA = 4;
const MOST_ITEMS = 100;

const LOOKS = {
  online: 'on',
  stopped: 'off',
  offline: 'off',
  disabled: 'off',
  stale: 'unknown',
  untested: 'unknown',
  unknown: 'unknown'
};

export function lookOf(state) {
  return LOOKS[stateName(state)] || 'warn';
}

export function light(look) {
  const node = element('span', `light ${look}`);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export function badge(state, label) {
  const node = element('span', 'badge', label || titleCase(stateName(state)));
  node.dataset.state = stateName(state);
  return node;
}

export function emptyText(text) {
  return element('p', 'empty-state', text);
}

export function setToolState(id, check) {
  const node = byId(id);
  const state = check?.display_state || 'unknown';
  node.dataset.state = stateName(state);
  node.textContent = titleCase(state);
}

export function checkedLine(check, now) {
  const checkedAt = append(element('span'), element('span', '', 'Checked '), observedTime(check.checked_at, now));
  return append(element('p', 'note checked spread'), checkedAt, checkLink(check));
}

export function observedTime(value, now) {
  const time = element('time', '', relativeTime(value, now));
  if (Number.isFinite(timestamp(value))) time.dateTime = value;
  time.title = fullTime(value);
  return time;
}

export function checkLink(check, label = 'Details') {
  const link = element('a', 'check-link', label);
  link.href = `#${encodeURIComponent(checkTarget(check))}`;
  link.dataset.focusKey = `link-${check.id}-${label}`;
  return link;
}

export function checkTarget(check) {
  return `check-${check.id}`;
}

// Shows any data a check reports: simple values in a list, and a fold-out part for each group.
// path tells the parts apart, so that a redraw can open the same ones again.
export function dataTree(data, path, depth = 0) {
  const tree = document.createDocumentFragment();
  const simpleValues = [];

  for (const [key, value] of entriesOf(data)) {
    if (value && typeof value === 'object') append(tree, dataGroup(key, value, `${path}/${key}`, depth));
    else simpleValues.push([titleCase(key), valueText(value, key)]);
  }

  if (simpleValues.length > 0) tree.prepend(dataList(simpleValues));
  return tree;
}

function dataGroup(key, value, path, depth) {
  const isList = Array.isArray(value);
  const size = isList ? ` (${value.length})` : '';
  const summary = element('summary', '', `${titleCase(key)}${size}`);
  summary.dataset.focusKey = `data-${path}`;
  const group = append(element('details', 'data-group'), summary);
  group.dataset.path = path;

  if (depth >= DEEPEST_DATA) return append(group, element('p', 'note', 'Further nesting is not shown here.'));
  if (!isList) return append(group, dataTree(value, path, depth + 1));

  const items = value.slice(0, MOST_ITEMS).map((item, index) => dataItem(item, index, path, depth));
  return append(group, items);
}

function dataItem(item, index, path, depth) {
  if (!item || typeof item !== 'object') return element('p', 'note', valueText(item));

  const name = item.id || item.name || `Item ${index + 1}`;
  return dataTree({[name]: item}, `${path}/${index}`, depth + 1);
}
