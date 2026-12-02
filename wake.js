// Wake through Spark from this device, even while Ark sleeps.
//
// Same protocol as the retired Home Power page (home-lab-config/phone-power/wake.js):
// the browser holds the wake-only phone key, never Spark's master key. It
// signs a short, expiring, single-use request and posts it to Spark's ntfy.sh
// channel; Spark answers with a signed acknowledgement on a second channel.
// Since about 2026-12-20 ntfy.sh refuses to publish from web pages, so the request
// goes through our Cloudflare Worker (deploy/wake-relay); the reply is still read
// from ntfy.sh directly.
// The key is imported as a non-extractable CryptoKey and kept in IndexedDB, so
// page scripts can use it but cannot read it back. Each site address has its own
// storage, so a device pairs once for this dashboard's address.
export const RELAY = 'https://ntfy.sh/';
export const PUBLISH = 'https://ark-wake-relay.atlasrealm.workers.dev/';
export const WAKE_TARGETS = ['ark', 'atlas', 'powerstation'];
const encoder = new TextEncoder();
const DB = 'ark-phone-wake';
const SLOT = 'wake-v1';

export const hex = bytes => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
function unhex(text) {
  if (!/^[a-f0-9]{64}$/.test(text)) throw new Error('Invalid wake key');
  return Uint8Array.from(text.match(/../g), byte => parseInt(byte, 16));
}
export const importWakeKey = text => crypto.subtle.importKey('raw', unhex(text), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
const mac = async (key, text) => hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
export async function topics(key) {
  return {command: 'spark-' + (await mac(key, 'relay-cmd')).slice(0, 24), ack: 'spark-' + (await mac(key, 'relay-ack')).slice(0, 24)};
}
export async function signed(key, kind, body) {
  const raw = JSON.stringify(body);
  return raw + '|' + await mac(key, kind + '\n' + raw);
}
export async function verified(key, kind, message) {
  if (typeof message !== 'string' || message.length > 1024 || !message.includes('|')) return null;
  const cut = message.lastIndexOf('|'), raw = message.slice(0, cut), signature = message.slice(cut + 1);
  if (!/^[a-f0-9]{64}$/.test(signature)) return null;
  if (!await crypto.subtle.verify('HMAC', key, unhex(signature), encoder.encode(kind + '\n' + raw))) return null;
  try { const object = JSON.parse(raw); return object && !Array.isArray(object) && typeof object === 'object' ? object : null; } catch { return null; }
}

function database() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser cannot keep a wake key')); return; }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('This browser cannot keep a wake key'));
  });
}
async function store(mode, use) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('keys', mode);
    const request = use(transaction.objectStore('keys'));
    transaction.oncomplete = () => { db.close(); resolve(request?.result ?? null); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
  });
}
export const storedKey = () => store('readonly', keys => keys.get(SLOT));
export const saveKey = key => store('readwrite', keys => { keys.put(key, SLOT); });
export const forgetKey = () => store('readwrite', keys => { keys.delete(SLOT); });

// Sends one signed request and waits up to 90 s for Spark's signed reply.
// Spark only accepts {c:'status'} and {c:'wake', t:<fixed target>} on this channel.
export async function sendRelay(key, command, onProgress = () => {}, transport = fetch) {
  if (!key) throw new Error('This device is not paired for wake yet');
  if (command.c !== 'status' && !(command.c === 'wake' && WAKE_TARGETS.includes(command.t))) throw new Error('Unsupported wake request');
  const channel = await topics(key), now = Math.floor(Date.now() / 1000);
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const body = {...command, ts: now, exp: now + 120, n: nonce};
  const offline = 'Could not reach the wake relay. Check this device has Internet.';
  const response = await transport(PUBLISH + channel.command, {method: 'POST', body: await signed(key, 'RELAY', body), credentials: 'omit', signal: AbortSignal.timeout(15000)}).catch(() => { throw new Error(offline); });
  if (!response.ok) {
    // The relay names the cause (for example ntfy.sh refusing or down); show it instead of guessing.
    const reason = await response.json().then(answer => typeof answer?.error === 'string' ? answer.error : '', () => '');
    throw new Error(`The wake relay could not pass the request on${reason ? `: ${reason}` : ` (HTTP ${response.status})`}.`);
  }
  await response.json();
  onProgress('Request sent. Waiting for Spark…');
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    // The request is already with Spark: one failed read only means asking again until the time is up.
    const lines = await transport(RELAY + channel.ack + '/json?poll=1&since=' + (now - 5), {cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12000)})
      .then(reply => reply.ok ? reply.text() : '').catch(() => '');
    for (const line of lines.split('\n')) {
      let event; try { event = JSON.parse(line); } catch { continue; }
      if (event.event !== 'message') continue;
      const ack = await verified(key, 'ACK', event.message);
      if (!ack || ack.re !== nonce || !Number.isInteger(ack.ts) || ack.ts < now - 5 || ack.ts > Math.floor(Date.now() / 1000) + 60) continue;
      if (ack.code < 200 || ack.code >= 300) throw new Error(ack.reply?.error || 'Spark refused the request');
      return ack.reply;
    }
  }
  throw new Error('No signed reply from Spark. The request may still have arrived; wait a minute before trying again.');
}
