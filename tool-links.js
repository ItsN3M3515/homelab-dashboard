// The links to the other sites of the lab. They follow the address this page was opened with.
import {byId} from './dom.js';
import {makeInert, publicCopy} from './public-copy.js';

const TOOLS = [
  {id: 'gatus-link', port: '8443'},
  {id: 'netdata-link', port: '8444'}
];
const MINECRAFT_PANEL = {id: 'minecraft-site', port: '8447', machine: 'atlas'};

const TOOLS_NEED_HTTPS = 'Tool links work on the deployed HTTPS dashboard.';
const SITES_NEED_HTTPS = 'Links to other sites work on the deployed HTTPS dashboard.';

export function connectToolLinks() {
  for (const tool of TOOLS) connect(tool, TOOLS_NEED_HTTPS);
  connect(MINECRAFT_PANEL, SITES_NEED_HTTPS);
}

function connect(site, needsHttps) {
  const link = byId(site.id);
  if (publicCopy) {
    makeInert(link);
    return;
  }
  if (window.location.protocol !== 'https:') {
    link.removeAttribute('target');
    link.setAttribute('aria-disabled', 'true');
    link.title = needsHttps;
    return;
  }
  link.href = addressOf(site);
}

// Without a machine the site is on this one; otherwise the first part of the name is replaced.
function addressOf({port, machine}) {
  const address = new URL(window.location.origin);
  address.port = port;
  if (machine) address.hostname = address.hostname.replace(/^[^.]+/, machine);
  return address.href;
}
