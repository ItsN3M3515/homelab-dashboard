// Works out what each recent night did: the backups, and waking Powerstation to pull its copy.
import {shortDate, timestamp} from './format.js';

const HOUR = 3_600_000;
const COPY_IS_FRESH_HOURS = 26; // One day, plus some room for a late night.
const COPY_IS_TOO_OLD_HOURS = 48;

const WAKE_OK = ['woke', 'woke-after-retry', 'already-on'];
const WAKE_WORDS = {
  woke: 'Woke',
  'woke-after-retry': 'Woke on the retry',
  'already-on': 'Was already on',
  failed: 'Did not wake',
  'no-backup': 'Not woken: Ark backup failed',
  missing: 'Not recorded'
};
const PULL_WORDS = {
  ok: 'pull verified',
  stale: 'pull found an old backup',
  failed: 'pull failed',
  unknown: 'pull not confirmed'
};

// Only a job's last success is known, not its history. That night gets a tick. Nights after it are
// empty, or late once the job is older than its limit. Nights before it are unknown.
export function backupNights(item, limitSeconds, now = Date.now(), count = 3) {
  const last = timestamp(item?.last_success_at);
  const isLate = Number.isFinite(limitSeconds) && now - last > limitSeconds * 1_000;
  const tonight = nightOf(now);

  const nights = [];
  for (let daysAgo = count - 1; daysAgo >= 0; daysAgo--) {
    const night = new Date(tonight);
    night.setDate(night.getDate() - daysAgo);

    const start = night.getTime();
    nights.push({start, mark: nightMark(start, tonight, last, isLate), label: shortDate(night)});
  }
  return nights;
}

function nightMark(night, tonight, last, isLate) {
  if (!Number.isFinite(last)) return 'unknown';

  const lastNight = nightOf(last);
  if (night < lastNight) return 'unknown';
  if (night === lastNight) return 'done';
  if (isLate) return 'late';
  return night === tonight ? 'pending' : 'none';
}

// A night runs from noon to noon in local time, so a run at 03:00 belongs to the evening before.
function nightOf(time) {
  const evening = new Date(time - 12 * HOUR);
  evening.setHours(0, 0, 0, 0);
  return evening.getTime();
}

export function wakeNights(wake) {
  const nights = Array.isArray(wake?.nights) ? wake.nights : [];
  return nights.filter(hasDate).map(night => {
    const [year, month, day] = night.date.split('-').map(Number);
    return {mark: wakeMark(night), words: wakeText(night), label: shortDate(new Date(year, month - 1, day))};
  });
}

function hasDate(night) {
  return /^\d{4}-\d{2}-\d{2}$/.test(night?.date || '');
}

function wakeMark(night) {
  if (night.result === 'missing') return 'unknown';
  if (night.result === 'failed') return 'failed';

  const isPulled = WAKE_OK.includes(night.result) && night.pull_result === 'ok';
  return isPulled ? 'done' : 'late';
}

export function wakeText(night) {
  if (!night) return 'No wake recorded';

  const words = WAKE_WORDS[night.result] || 'Unknown result';
  if (!WAKE_OK.includes(night.result)) return words;
  return `${words}, ${PULL_WORDS[night.pull_result] || PULL_WORDS.unknown}`;
}

export function copyAgeLook(item, now = Date.now()) {
  const pulled = timestamp(item?.last_success_at);
  if (!Number.isFinite(pulled)) return 'unknown';

  const hours = (now - pulled) / HOUR;
  if (hours <= COPY_IS_FRESH_HOURS) return 'on';
  if (hours <= COPY_IS_TOO_OLD_HOURS) return 'warn';
  return 'bad';
}
