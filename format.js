// Turns times, sizes and other values into the words the page shows.

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
const LONGEST_TEXT = 2_000;

export function titleCase(value) {
  const words = String(value || '').replace(/[_-]/g, ' ');
  return words.replace(/^./, first => first.toUpperCase());
}

export function timestamp(value) {
  return typeof value === 'string' && value ? Date.parse(value) : NaN;
}

export function relativeTime(value, now = Date.now()) {
  const date = timestamp(value);
  if (!Number.isFinite(date)) return 'Never observed';

  const age = Math.max(0, now - date);
  if (age < 5 * SECOND) return 'just now';
  if (age < MINUTE) return `${Math.floor(age / SECOND)}s ago`;
  if (age < HOUR) return `${Math.floor(age / MINUTE)}m ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`;
  return `${Math.floor(age / DAY)}d ago`;
}

export function fullTime(value) {
  const date = timestamp(value);
  if (!Number.isFinite(date)) return 'Never / no evidence';

  return new Date(date).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'medium'});
}

// The time of day at home, wherever this device is.
export function clockTime(at) {
  return new Date(at).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota'});
}

export function dayAndTime(value) {
  const date = timestamp(value);
  if (!Number.isFinite(date)) return '—';

  return new Date(date).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
}

export function shortDate(date) {
  return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return 'Unknown';

  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ${Math.floor(seconds % 3_600 / 60)}m`;
  return `${Math.floor(seconds / 86_400)}d ${Math.floor(seconds % 86_400 / 3_600)}h`;
}

export function bytes(value) {
  if (!Number.isFinite(value) || value < 0) return 'Unknown';

  const power = Math.floor(Math.log2(value || 1) / 10);
  const unit = Math.min(power, BYTE_UNITS.length - 1);
  const amount = value / 1024 ** unit;
  const digits = unit === 0 ? 0 : 1;
  return `${amount.toLocaleString(undefined, {maximumFractionDigits: digits})} ${BYTE_UNITS[unit]}`;
}

export function percentText(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : '—';
}

// For a fact that is true, false or not reported.
export function eitherWord(value, whenTrue, whenFalse, otherwise) {
  if (value === true) return whenTrue;
  return value === false ? whenFalse : otherwise;
}

// The end of the key says what a number measures, as in "free_bytes".
export function valueText(value, key = '') {
  if (value === null || value === undefined) return 'Unknown';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return numberText(value, key);
  if (typeof value === 'string') return shortened(value);
  return 'See details';
}

function numberText(value, key) {
  if (!Number.isFinite(value)) return 'Unknown';
  if (key.endsWith('_bytes')) return bytes(value);
  if (key.endsWith('_percent')) return `${value.toFixed(1)}%`;
  if (key.endsWith('_seconds')) return duration(value);
  return value.toLocaleString(undefined, {maximumFractionDigits: 2});
}

function shortened(text) {
  return text.length > LONGEST_TEXT ? `${text.slice(0, LONGEST_TEXT)}…` : text;
}

export function playerText(data) {
  const online = data?.players_online;
  const max = data?.players_max;
  if (!isCount(online) || !isCount(max)) return null;

  return `${online} / ${max}`;
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}
