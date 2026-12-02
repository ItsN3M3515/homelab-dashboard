// Starts the page: draws the report, keeps it fresh, and connects the controls.
import {renderActivity} from './activity.js';
import {renderAttention} from './attention.js';
import {renderBackups} from './backups.js';
import {renderChecks} from './checks.js';
import {append, byId, element} from './dom.js';
import {closeFeed, currentView, isOpen, loadSavedReport, refresh, reloadOnce, snapshot} from './feed.js';
import {titleCase} from './format.js';
import {renderHeader, renderSidebar} from './header.js';
import {renderMachines} from './machine-cards.js';
import {renderMachinePanels} from './machine-panels.js';
import {viewNow} from './public-copy.js';
import {onRedraw} from './redraw.js';
import {renderServices} from './services.js';
import {STATES} from './state.js';
import {renderSync} from './sync.js';
import {renderTiles} from './tiles.js';
import {connectToolLinks} from './tool-links.js';
import {route} from './views.js';
import {loadWakeKey, pairOrForget, wakeArk} from './wake-pairing.js';

const REFRESH_EVERY_MS = 15_000;
const REDRAW_EVERY_MS = 5_000; // The ages on the page grow between two reports.

function render() {
  if (!isOpen) return;

  const now = viewNow();
  const view = currentView();
  const groups = snapshot ? renderMachines(view, now) : [];
  renderHeader(view, now, groups);
  renderSidebar(view, groups);
  if (!snapshot) return;

  renderAttention(view, now);
  renderTiles(view, now);
  renderMachinePanels(view, now);
  renderSync(view, now);
  renderBackups(view, now);
  renderServices(view, now);
  renderChecks(view.checks, now);
  renderActivity(now);
}

function connectControls() {
  const filterChecks = () => renderChecks(currentView().checks, viewNow());
  byId('refresh').addEventListener('click', refresh);
  byId('check-search').addEventListener('input', filterChecks);
  byId('state-filter').addEventListener('change', filterChecks);
  byId('wake-ark').addEventListener('click', wakeArk);
  byId('pair-wake').addEventListener('click', pairOrForget);
  window.addEventListener('hashchange', route);
}

function explainStates() {
  const guide = byId('state-guide');
  for (const [state, explanation] of Object.entries(STATES)) {
    append(guide, element('dt', '', titleCase(state)), element('dd', '', explanation));
  }
}

function keepFresh() {
  const refreshTimer = setInterval(refresh, REFRESH_EVERY_MS);
  const redrawTimer = setInterval(render, REDRAW_EVERY_MS);

  window.addEventListener('pagehide', () => {
    closeFeed();
    clearInterval(refreshTimer);
    clearInterval(redrawTimer);
  });
  // The browser can bring a left page back as it was, with its timers stopped.
  window.addEventListener('pageshow', event => {
    if (event.persisted) window.location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    render();
    refresh();
  });
}

// The service worker keeps the page itself on this device, so it opens while Ark sleeps.
function installWorker() {
  if (!('serviceWorker' in navigator)) return;

  const isSecure = window.location.protocol === 'https:';
  if (isSecure) navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', event => {
    const hasNewRelease = event.data?.type === 'ark-updated';
    if (hasNewRelease) reloadOnce('The dashboard was updated. Reloading this page…');
  });
}

connectControls();
explainStates();
connectToolLinks();
keepFresh();
installWorker();

onRedraw(render);
loadWakeKey();
loadSavedReport();
route();
render();
// The first answer can take seconds. The address is followed again only when nobody has acted since.
let hasActed = false;
for (const action of ['pointerdown', 'keydown', 'wheel']) {
  document.addEventListener(action, () => { hasActed = true; });
}
refresh().then(() => {
  if (!hasActed) route();
});
