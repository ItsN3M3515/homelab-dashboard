// Reads values out of a report safely: anything of the wrong shape counts as missing.

const MOST_ITEMS = 100;
const MOST_ENTRIES = 80;

export function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function listOf(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(item => item && typeof item === 'object').slice(0, MOST_ITEMS);
}

export function entriesOf(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).slice(0, MOST_ENTRIES);
}
