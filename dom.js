// The small steps every part of the page is built with.

export function byId(id) {
  return document.getElementById(id);
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

// Skips missing children, so a part that is not needed can simply be null.
export function append(parent, ...children) {
  for (const child of children.flat()) {
    if (child) parent.append(child);
  }
  return parent;
}

// The focus key finds the same control again after a redraw.
export function button(text, className, focusKey, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.dataset.focusKey = focusKey;
  node.addEventListener('click', onClick);
  return node;
}

export function svg(className, viewBox, shapes) {
  const node = element('span', className);
  node.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${shapes}</svg>`;
  return node;
}

export function setStyleVariable(node, name, value) {
  node.style?.setProperty(name, value);
}

// Separate facts on one line, held apart by space alone.
export function spread(tag, className, items) {
  return append(element(tag, `${className} spread`), spreadItems(items));
}

export function spreadItems(items) {
  return items.filter(Boolean).map(item => element('span', '', `${item} `));
}

export function dataList(entries, className = 'data-list') {
  const list = element('dl', className);
  for (const [name, value] of entries) {
    append(list, element('dt', '', name), element('dd', '', value));
  }
  return list;
}

export function replaceContent(id, children) {
  replaceChildren(byId(id), children);
}

// Puts keyboard focus back on the same control afterwards.
export function replaceChildren(parent, children) {
  if (!parent) return;

  const hasFocus = parent.contains(document.activeElement);
  const focusKey = hasFocus ? document.activeElement?.dataset.focusKey : null;
  parent.replaceChildren(...[children].flat().filter(Boolean));

  // A redraw must not restart the drawings' animations: run them on the page's clock.
  const animations = parent.getAnimations?.({subtree: true}) || [];
  for (const animation of animations) animation.startTime = 0;

  if (focusKey) focusOn(parent, focusKey);
}

function focusOn(parent, focusKey) {
  const controls = [...parent.querySelectorAll('[data-focus-key]')];
  const control = controls.find(node => node.dataset.focusKey === focusKey);
  control?.focus({preventScroll: true});
}

export function announce(message) {
  byId('announcer').textContent = message;
}
