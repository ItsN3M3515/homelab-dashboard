// Waking through Spark from this device. The key comes from Ark once, while Ark is awake, and stays
// in this browser. Waking then goes through the relay, so it also works while Ark sleeps.
import {byId} from './dom.js';
import {abortAfter, arkAnswers, isOpen, refresh, snapshot} from './feed.js';
import {redraw} from './redraw.js';
import {forgetKey, importWakeKey, saveKey, sendRelay, storedKey} from './wake.js';

export let wakeKey = null;

let keyStorage = 'loading'; // loading | ready | unsupported
let isWaking = false;
let isPairing = false;
let pairingProblem = ''; // Why the last attempt failed, until the next one.

const ANSWER_LIMIT_MS = 150_000;
const PAUSE_MS = 5_000;
const PAIRING_LIMIT_MS = 15_000;

const ASLEEP_TEXT = 'Ark is not answering. Spark can wake it.';
const NO_KEY_TEXT = 'Ark is not answering. This browser cannot keep a wake key: wake Ark from another device.';
const UNPAIRED_TEXT = 'Ark is not answering. This device is not paired for wake: use a paired device, or pair this one once Ark is awake.';

export async function loadWakeKey() {
  try {
    wakeKey = await storedKey();
    keyStorage = 'ready';
  } catch {
    keyStorage = 'unsupported';
  }

  showWake();
  if (snapshot) redraw();
}

export function showWake(message) {
  showWakeButton(message);
  showPairing();
}

function showWakeButton(message) {
  const wakeButton = byId('wake-ark');
  wakeButton.hidden = !wakeKey;
  wakeButton.disabled = isWaking;
  if (isWaking) wakeButton.setAttribute('aria-busy', 'true');
  else wakeButton.removeAttribute('aria-busy');

  const text = byId('wake-text');
  text.textContent = message ?? wakeText(text.textContent);
}

// The result of the last wake stays on screen until Ark answers.
function wakeText(shown) {
  if (!wakeKey && keyStorage === 'unsupported') return NO_KEY_TEXT;
  if (!wakeKey && keyStorage === 'ready') return UNPAIRED_TEXT;

  const isOutdated = shown === UNPAIRED_TEXT || (arkAnswers() && !isWaking);
  return isOutdated ? ASLEEP_TEXT : shown;
}

function showPairing() {
  const pairButton = byId('pair-wake');
  const mayPair = wakeKey || arkAnswers();
  pairButton.textContent = wakeKey ? 'Forget wake on this device' : 'Pair this device for wake';
  pairButton.disabled = isPairing || isWaking || keyStorage !== 'ready' || !mayPair;

  if (!isPairing) byId('wake-status').textContent = pairingText();
}

function pairingText() {
  if (pairingProblem) return pairingProblem;
  if (keyStorage === 'loading') return "Checking this device's wake pairing…";
  if (keyStorage === 'unsupported') return 'This browser cannot keep a wake key. Wake Ark from another device.';
  if (wakeKey) return 'Paired. This device can wake Ark, Atlas and Powerstation through Spark, even while all are asleep.';
  if (arkAnswers()) return 'Not paired. Pair once now; Wake Ark then works from this device while Ark sleeps.';
  return 'Not paired. Pairing needs Ark awake.';
}

export async function pairOrForget() {
  if (isPairing || isWaking) return;

  pairingProblem = '';
  if (wakeKey) await forgetPairing();
  else await pairThisDevice();
}

async function forgetPairing() {
  if (!window.confirm('Forget wake on this device? Pairing again needs Ark awake.')) return;

  try {
    await forgetKey();
    wakeKey = null;
  } catch (error) {
    pairingProblem = error.message;
  }
  showWake();
  redraw();
}

async function pairThisDevice() {
  const status = byId('wake-status');
  isPairing = true;
  showWake();

  try {
    status.textContent = 'Asking Ark for the wake key…';
    const key = await askArkForKey();

    status.textContent = 'Checking Spark answers this key…';
    const reply = await sendRelay(key, {c: 'status'}, text => { status.textContent = text; });
    if (!canWakeByPhone(reply?.version)) {
      throw new Error('Spark needs its phone-wake update (0.3.0 or later) before pairing.');
    }

    await saveKey(key);
    wakeKey = key;
    isPairing = false;
    showWake();
    redraw();
  } catch (error) {
    isPairing = false;
    const reason = error.name === 'AbortError' ? 'Ark did not answer.' : error.message;
    pairingProblem = `Not paired. ${reason}`;
    showWake();
  }
}

async function askArkForKey() {
  const response = await fetch('/api/v1/actions/phone/pair-wake', {
    method: 'POST',
    signal: abortAfter(PAIRING_LIMIT_MS),
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {'Accept': 'application/json', 'X-Ark-Action': '1'}
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(refusalText(response.status, body));

  const key = await importWakeKey(String(body?.pairing?.key || ''));
  body.pairing.key = '';
  return key;
}

function refusalText(status, body) {
  if (status === 503) return 'Wake pairing is not set up on Ark yet.';
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  return body?.error?.message || 'Ark refused the pairing.';
}

// Phone wake came with Spark's version 0.3.0.
function canWakeByPhone(version) {
  const [major, minor] = String(version || '').split('.').map(Number);
  return major !== 0 || minor >= 3;
}

export async function wakeArk() {
  if (!wakeKey || isWaking) return;

  isWaking = true;
  showWake('Contacting Spark…');
  try {
    const reply = await sendRelay(wakeKey, {c: 'wake', t: 'ark', d: 0}, text => showWake(text));
    if (reply?.queued !== 'ark') throw new Error('Spark did not confirm the Ark wake.');

    showWake('Spark sent the wake. Waiting for Ark…');
    const isAwake = await waitForArk();
    showWake(isAwake
      ? 'Ark is awake.'
      : 'Spark sent the wake, but Ark has not answered yet. Check its power and Ethernet, then try again.');
  } catch (error) {
    showWake(error.message);
  } finally {
    isWaking = false;
    showWake();
  }
}

async function waitForArk() {
  const until = Date.now() + ANSWER_LIMIT_MS;
  while (Date.now() < until && isOpen) {
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
    await refresh();
    if (arkAnswers()) return true;
  }
  return false;
}
