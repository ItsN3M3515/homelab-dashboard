// The network in the Services section: Tailscale, the internet connection and the certificates.
import {append, element, replaceContent} from './dom.js';
import {relativeTime, timestamp, titleCase, valueText} from './format.js';
import {checkedLine, emptyText, light, lookOf} from './parts.js';
import {isPrivate} from './public-copy.js';
import {taskGroup} from './task-buttons.js';
import {isNumber, listOf} from './values.js';
import {find} from './view.js';

const SOON_EXPIRED_DAYS = 14;

export function renderTailscale(view, now) {
  const tailscale = find(view, 'tailscale');
  if (!tailscale) {
    replaceContent('tailscale-content', emptyText('Not checked yet.'));
    return;
  }

  const isOnline = tailscale.display_state === 'online';
  const peers = listOf(tailscale.data?.peers).map(peer => peerRow(peer, now));
  replaceContent('tailscale-content', [
    element('b', `fig-line${isOnline ? '' : ' problem'}`, isOnline ? peersText(tailscale.data) : problemText(tailscale)),
    peers.length > 0 ? append(element('ul', 'peers'), peers) : null,
    element('p', 'note', exitNodeText(tailscale)),
    taskGroup('Exit node', [exitNodeTask(tailscale)], view),
    checkedLine(tailscale, now)
  ]);
}

function peersText(data) {
  return `${valueText(data?.peers_online)} of ${valueText(data?.peers_total)} peers online`;
}

function problemText(check) {
  return check.summary || titleCase(check.display_state);
}

function peerRow(peer, now) {
  return append(element('li', 'peer'),
    light(peer.online ? 'on' : 'off'),
    element('span', 'peer-name', `${peer.name || 'Unnamed'}${peer.self ? ' (Ark)' : ''}`),
    element('span', 'label', peerText(peer, now)));
}

function peerText(peer, now) {
  if (peer.self) return 'This machine';
  if (peer.online) return titleCase(peer.path || 'online');
  return peer.last_seen ? `Seen ${relativeTime(peer.last_seen, now)}` : 'Offline';
}

function exitNodeText(tailscale) {
  const offersExit = tailscale.data?.self_offers_exit_node;
  if (typeof offersExit !== 'boolean') return noExitNodeFact(tailscale);

  const used = tailscale.data.exit_node_in_use;
  const offer = offersExit ? 'Ark offers itself as an exit node.' : 'Ark is not an exit node.';
  return used ? `${offer} Ark uses ${used} as its exit node.` : offer;
}

export function noExitNodeFact(tailscale) {
  return tailscale.data?.self_offers_exit_node === 'private' ? 'Exit node private' : 'Exit node unknown';
}

export function exitNodeTask(tailscale) {
  return tailscale.data?.self_offers_exit_node === true ? 'ark.exit-node-off' : 'ark.exit-node-on';
}

export function renderInternet(view, now) {
  const internet = find(view, 'internet');
  const tasks = taskGroup('Tasks', ['ark.speed-test'], view);
  if (!internet) {
    replaceContent('internet-content', [emptyText('The internet check is not set up.'), tasks]);
    return;
  }

  const isOnline = internet.display_state === 'online';
  const {latency_ms: latency, target} = internet.data || {};
  const text = isOnline ? `${valueText(latency)} ms to ${target || 'the test site'}` : problemText(internet);
  replaceContent('internet-content', [
    append(element('div', 'state'), light(lookOf(internet.display_state)), element('b', 'fig-line', text)),
    tasks,
    checkedLine(internet, now)
  ]);
}

export function renderCertificates(view, now) {
  const check = find(view, 'certificates');
  if (!check) {
    replaceContent('certs-content', emptyText('No certificates are watched.'));
    return;
  }
  if (isPrivate(check)) {
    replaceContent('certs-content', emptyText('Private'));
    return;
  }

  const rows = listOf(check.data?.certificates).map(certificate => certificateRow(certificate, now));
  replaceContent('certs-content', [
    rows.length > 0 ? append(element('ul', 'services'), rows) : emptyText('No certificates reported.'),
    element('p', 'note', `Tailscale renews these by itself; amber below ${SOON_EXPIRED_DAYS} days.`),
    checkedLine(check, now)
  ]);
}

function certificateRow(certificate, now) {
  const needsCare = !certificate.ok || expiresSoon(certificate);
  const name = String(certificate.target || '?').replace(/\.[a-z0-9-]+\.ts\.net/, '');
  return append(element('li', 'service'),
    light(needsCare ? 'warn' : 'on'),
    element('span', '', name),
    element('span', `label${needsCare ? ' problem' : ''}`, expiryText(certificate, now)));
}

export function expiresSoon(certificate) {
  return isNumber(certificate.days_left) && certificate.days_left < SOON_EXPIRED_DAYS;
}

function expiryText(certificate, now) {
  if (!isNumber(certificate.days_left)) return 'Not readable';
  return isExpired(certificate, now) ? 'Expired' : `${certificate.days_left} days`;
}

// days_left counts whole days, so it is still 0 on the day after the expiry.
export function isExpired(certificate, now) {
  return certificate.days_left < 0 || timestamp(certificate.not_after) <= now;
}
