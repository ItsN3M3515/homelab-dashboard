// One ring per disk: it fills clockwise from the top, with the percentage inside.
import {append, element, setStyleVariable, svg} from './dom.js';
import {bytes, percentText} from './format.js';
import {DISK_ALERT} from './machines.js';
import {isNumber, listOf} from './values.js';

const MOST_DISKS = 8;
const LONGEST_NAME = 24;
const RING_SHAPES = '<circle class="track" cx="32" cy="32" r="28"/><circle class="fill" cx="32" cy="32" r="28" pathLength="100"/>';

export function diskRings(disks, isStale) {
  const rows = listOf(disks).slice(0, MOST_DISKS).map(disk => {
    const text = append(element('div', 'disk-text'),
      element('span', 'disk-name', String(disk.mount || '?').slice(0, LONGEST_NAME)),
      element('span', 'disk-free', freeText(disk)),
      isStale ? null : growthNote(disk.used_change_7d_bytes));
    return append(element('div', 'disk'), diskRing(disk.used_percent), text);
  });
  return append(element('div', 'disks'), rows);
}

function diskRing(usedPercent) {
  const ring = svg(`ring${ringLook(usedPercent)}`, '0 0 64 64', RING_SHAPES);
  const filled = isNumber(usedPercent) ? Math.min(100, Math.max(0, usedPercent)) : 0;
  setStyleVariable(ring, '--v', filled);
  return append(ring, element('b', '', percentText(usedPercent)));
}

function ringLook(usedPercent) {
  if (!isNumber(usedPercent)) return ' unk';
  return usedPercent > DISK_ALERT ? ' hot' : '';
}

function freeText(disk) {
  if (!isNumber(disk.free_bytes)) return 'Free space unknown';

  const total = isNumber(disk.total_bytes) ? ` of ${bytes(disk.total_bytes)}` : '';
  return `${bytes(disk.free_bytes)} free${total}`;
}

function growthNote(change) {
  if (!isNumber(change)) return null;

  const sign = change > 0 ? '+' : '−';
  const text = change === 0 ? 'No change in 7d' : `${sign}${bytes(Math.abs(change))} used in 7d`;
  return element('span', 'note disk-growth', text);
}
