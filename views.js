// The sidebar shows one section at a time, and the address keeps which one (#machines).
import {revealCheck} from './checks.js';
import {byId} from './dom.js';

const VIEWS = ['overview', 'machines', 'storage', 'services', 'checks', 'activity'];
const OLD_NAMES = {devices: 'overview', tools: 'services', diagnostics: 'checks', monitoring: 'services'};
const ENTER_ANIMATION_MS = 2_400;

let shown = '';
let enterTimer = 0;
let awaitedPanel = '';

// Shows what the address asks for: a section, or one check or panel inside a section.
export function route() {
  const id = idInAddress();
  if (id.startsWith('check-')) {
    showView('checks');
    revealCheck(id);
  } else if (id.startsWith('panel-')) {
    showView('machines');
    awaitedPanel = id;
    revealPanel();
  } else if (id === 'minecraft-diagnosis') {
    showView('services');
    revealDiagnosis(id);
  } else {
    openView(VIEWS.includes(id) ? id : OLD_NAMES[id] || shown || 'overview');
  }
}

function idInAddress() {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return '';
  }
}

function openView(name) {
  if (name === shown) return;

  showView(name);
  // Once more on the next frame, because the browser scrolls to the address by itself.
  window.scrollTo?.(0, 0);
  window.requestAnimationFrame?.(() => window.scrollTo?.(0, 0));
}

function showView(name) {
  if (shown !== name) playEnterAnimation(byId(name));
  shown = name;

  for (const view of VIEWS) {
    const node = byId(view);
    if (node) node.hidden = view !== name;
  }
  for (const link of document.querySelectorAll('a.nav-link')) {
    const isCurrent = link.getAttribute?.('href') === `#${name}` || link.href === `#${name}`;
    if (isCurrent) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function playEnterAnimation(node) {
  if (!node) return;

  node.dataset.enter = '';
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => { delete node.dataset.enter; }, ENTER_ANIMATION_MS);
}

// A link to a panel can arrive before the first report has drawn the panels, so this is called
// again once they are drawn.
export function revealPanel() {
  const panel = awaitedPanel && byId(awaitedPanel);
  if (!panel) return;

  awaitedPanel = '';
  panel.scrollIntoView?.({block: 'start'});
  panel.focus?.({preventScroll: true});
}

function revealDiagnosis(id) {
  const diagnosis = byId(id);
  if (!diagnosis) return;

  diagnosis.open = true;
  diagnosis.scrollIntoView({block: 'nearest'});
  diagnosis.querySelector('summary')?.focus({preventScroll: true});
}
