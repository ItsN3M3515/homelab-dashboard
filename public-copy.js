// The public read-only copy of this page (deploy/portfolio), which sets window.arkCopy.

export const publicCopy = window.arkCopy || null;

// The copy's report is minutes old, so states and ages are worked out at the time it was taken.
export function viewNow() {
  return publicCopy ? publicCopy.now() : Date.now();
}

// The copy keeps links to private places in the layout, but they lead nowhere.
export function makeInert(link) {
  link.removeAttribute('href');
  link.removeAttribute('target');
  link.setAttribute('aria-disabled', 'true');
  link.title = 'Read-only copy';
}

// A check whose values the copy withholds.
export function isPrivate(check) {
  return check?.data?.private === true;
}
