// Lighting, ported from the home-lab web template (Lighting v2, 2026-11-27).
// All numbers live in style.css as --l-* tokens; this file only places the lamp.
// Mode: <html data-light="full|lite|off">.
//   full  a desktop with a mouse: the lamp follows the pointer
//   lite  touch, narrow screens, data saver or few cores: the lamp stays fixed, nothing runs per frame
//   off   none of the lighting rules apply
// L switches lighting on and off; ?light=full|lite|off (or #light=...) forces a mode.
// The machine cards are built by app.js after the first fetch, so this file watches
// #device-cards and picks new cards up as they appear.
const root = document.documentElement;
const forced = (/[?&#]light=(full|lite|off)\b/.exec(location.search + location.hash) || [])[1];
const tier = () => (matchMedia('(pointer: coarse)').matches || matchMedia('(max-width: 700px)').matches ||
  navigator.connection?.saveData || (navigator.hardwareConcurrency || 8) <= 2) ? 'lite' : 'full';
const still = matchMedia('(prefers-reduced-motion: reduce)');
let off = forced === 'off';

function mode() {
  const next = off ? 'off' : forced && forced !== 'off' ? forced : tier();
  root.dataset.light = next;
  if (next !== 'off') bleed();
  if (next === 'full' && !still.matches) lampStart(); else lampStop();
}

// ---- Sweep: when a card turns over, one band of lamp light crosses the face coming round ----
const sweep = new MutationObserver(list => list.forEach(m => {
  const node = m.target;
  if (m.oldValue === node.getAttribute('data-open') || root.dataset.light === 'off' || still.matches) return;
  node.removeAttribute('data-l-sweep'); void node.offsetWidth; node.setAttribute('data-l-sweep', '');
}));
['animationend', 'animationcancel'].forEach(type => document.addEventListener(type, event => {
  if (event.animationName === 'l-sweep') event.target.closest?.('[data-l-sweep]')?.removeAttribute('data-l-sweep');
}));

// ---- Bounce: a card's edge facing a lit neighbour (on = green, problem = amber) picks up its colour ----
const GAP = 40;
function facing(a, all) {   // the colours of the lit neighbours on each side of a
  const side = {l: 0, r: 0, t: 0, b: 0};
  for (const n of all) {
    if (n === a || !n.c) continue;
    const rows = n.t < a.b && n.b > a.t, cols = n.l < a.r && n.r > a.l;
    if (rows && n.r <= a.l && a.l - n.r < GAP) side.l = n.c;
    if (rows && n.l >= a.r && n.l - a.r < GAP) side.r = n.c;
    if (cols && n.b <= a.t && a.t - n.b < GAP) side.t = n.c;
    if (cols && n.t >= a.b && n.t - a.b < GAP) side.b = n.c;
  }
  return side;
}
const boxOf = (node, c) => ({node, l: node.offsetLeft, t: node.offsetTop, r: node.offsetLeft + node.offsetWidth, b: node.offsetTop + node.offsetHeight, c});
const BLEED = {on: 'var(--l-bleed-on)', warn: 'var(--l-bleed-warn)'};
const cardsHost = document.getElementById('device-cards');
const machines = () => [...cardsHost.querySelectorAll('.machine')];
function bleed() {
  const box = machines().map(node => boxOf(node, BLEED[node.dataset.state]));
  for (const a of box) {
    const side = facing(a, box);
    for (const k in side) side[k] ? a.node.style.setProperty(`--l-bl-${k}`, side[k]) : a.node.style.removeProperty(`--l-bl-${k}`);
  }
  pools();
}

// ---- Pools: each lit status in a panel lights the paper around it. Painted as background layers,
// so the panel cuts them off. A panel's own light gets the full wash; a light in a list gets a small
// pool. No bounce here: an amber edge on a healthy panel reads as that panel's own problem. ----
const LIT = '.light:is(.on, .warn, .bad), .badge:is([data-state="online"], [data-state="failed"], [data-state="unreachable"], [data-state="stale"])';
const hueOf = node => node.matches('.light.bad') ? 'red' : node.matches('.light.on, .badge[data-state="online"]') ? 'green' : 'amber';
const ORDER = ['red', 'amber', 'green'];   // a problem is painted on top
const pool = ({x, y, hue, small}) => {
  const a = part => `color-mix(in srgb, var(--${hue}) calc(var(${small ? '--l-pool' : '--l-wash'}) * ${part}%), transparent)`;
  return `radial-gradient(var(${small ? '--l-pool-r' : '--l-wash-r'}) circle at ${x}px ${y}px, ${a(100)}, ${a(41)} 25%, ${a(18)} 45%, ${a(7)} 70%, transparent) padding-box,`;
};
const setOnce = (node, name, value) => { if (node.style.getPropertyValue(name) !== value) value ? node.style.setProperty(name, value) : node.style.removeProperty(name); };
function pools() {
  // read every place first, then write, so the browser lays the page out once
  const figs = [...document.querySelectorAll('.view:not([hidden]) .fig')].map(fig => {
    const [fx, fy] = place(fig);
    const lights = [...fig.querySelectorAll(LIT)].filter(node => node.offsetWidth && !node.closest('.node')).map(node => {
      const [x, y] = place(node);
      return {x: Math.round(x - fx + node.offsetWidth / 2), y: Math.round(y - fy + node.offsetHeight / 2), hue: hueOf(node), small: !!node.closest('li, .chip, .badge')};
    }).sort((a, b) => ORDER.indexOf(a.hue) - ORDER.indexOf(b.hue));
    return {fig, lights};
  });
  for (const {fig, lights} of figs) setOnce(fig, '--l-pools', lights.map(pool).join(' '));
}

// ---- Lit drawings (full only): each machine drawing's strokes shine on the side facing the lamp ----
const lits = [];
let defs = null;
function litAdd(svg) {
  if (lits.some(l => l.svg === svg)) return;
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    defs.setAttribute('aria-hidden', 'true'); defs.setAttribute('class', 'l-defs');
    document.body.append(defs);
  }
  const i = lits.length;
  const k = parseFloat(getComputedStyle(root).getPropertyValue('--l-emboss')) || .5;
  defs.insertAdjacentHTML('beforeend', `<filter id="l-lit-${i}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="1" result="b"/>
    <feSpecularLighting in="b" surfaceScale="2" specularConstant="1" specularExponent="16" lighting-color="#fff" result="s"><fePointLight x="0" y="0" z="420"/></feSpecularLighting>
    <feComposite in="s" in2="SourceAlpha" operator="in" result="sl"/>
    <feComposite in="SourceGraphic" in2="sl" operator="arithmetic" k1="0" k2="1" k3="${k}" k4="0"/></filter>`);
  lits.push({svg, box: svg.parentNode, light: defs.querySelector(`#l-lit-${i} fePointLight`), i, x: 0, y: 0, was: ''});
}

// ---- The lamp: eases toward the pointer and stops once settled. Places are cached from layout
// offsets (which ignore flips and hover growth); only things on screen are updated per frame. ----
const lamp = {x: 0, y: 0, tx: 0, ty: 0, raf: 0, last: 0, on: false, sx: 0, sy: 0, height: 420, slope: 1.5, trail: 90, near: 180};
const props = ['--mx', '--my', '--sx', '--sy', '--near', '--out'];
let lit = [];
const near = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  entries.forEach(e => { const r = lit.find(item => item.node === e.target); if (r) r.seen = e.isIntersecting; });
  lampLight();
}, {rootMargin: '200px'}) : null;

// Called on start and whenever the cards change: picks up new cards, figures and buttons.
function collect() {
  const nodes = [...document.querySelectorAll('.view:not([hidden]) :is(.machine, .fig, button.btn), .side button.btn')];
  const keep = lit.filter(r => nodes.includes(r.node));
  for (const r of lit) if (!keep.includes(r)) near?.unobserve(r.node);
  for (const node of nodes) if (!keep.some(r => r.node === node)) { const r = {node, x: 0, y: 0, w: 0, h: 0, seen: !near, was: []}; keep.push(r); near?.observe(node); }
  lit = keep;
  if (lamp.on) document.querySelectorAll('.machine .icon svg').forEach(svg => { litAdd(svg); svg.style.setProperty('--l-lit', `url(#l-lit-${lits.find(l => l.svg === svg).i})`); });
}
const place = node => { let x = 0, y = 0; for (let n = node; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; };
function measure() {
  lamp.sx = scrollX; lamp.sy = scrollY;
  for (const r of lit) { [r.x, r.y] = place(r.node); r.w = r.node.offsetWidth; r.h = r.node.offsetHeight; }
  for (const l of lits) [l.x, l.y] = place(l.box);
}
function frame(now) {
  lamp.raf = 0;
  if (!lamp.on) return;
  const k = 1 - Math.exp(-Math.min(64, now - (lamp.last || now - 16)) / lamp.trail);
  lamp.last = now;
  lamp.x += (lamp.tx - lamp.x) * k; lamp.y += (lamp.ty - lamp.y) * k;
  const moving = Math.abs(lamp.tx - lamp.x) + Math.abs(lamp.ty - lamp.y) > .25;
  if (!moving) { lamp.x = lamp.tx; lamp.y = lamp.ty; lamp.last = 0; }
  root.style.setProperty('--lx', `${lamp.x.toFixed(1)}px`);
  root.style.setProperty('--ly', `${lamp.y.toFixed(1)}px`);
  for (const r of lit) {
    if (!r.seen) continue;
    const mx = lamp.x + lamp.sx - r.x, my = lamp.y + lamp.sy - r.y;          // the lamp in this thing's own box
    const dx = r.w / 2 - mx, dy = r.h / 2 - my, d = Math.hypot(dx, dy) || 1;  // from the lamp to its centre
    const s = Math.min(d / lamp.height, lamp.slope) / d;                      // shadow slope, capped
    const inside = Math.min(mx, r.w - mx, my, r.h - my);                      // > 0 while the lamp is over it
    const away = inside >= 0 ? 0 : Math.hypot(Math.max(-mx, 0, mx - r.w), Math.max(-my, 0, my - r.h));
    const v = [`${mx.toFixed(0)}px`, `${my.toFixed(0)}px`, (dx * s).toFixed(2), (dy * s).toFixed(2),
      (1 / (1 + (away / lamp.near) ** 2)).toFixed(2), Math.min(1, Math.max(0, 1 - inside / 24)).toFixed(2)];
    for (let i = 0; i < 6; i++) if (v[i] !== r.was[i]) r.node.style.setProperty(props[i], r.was[i] = v[i]);
  }
  for (const l of lits) {   // the drawing's light, in the drawing's own units (76px shows 80)
    const at = `${((lamp.x + lamp.sx - l.x) / .95).toFixed(0)} ${((lamp.y + lamp.sy - l.y) / .95).toFixed(0)}`;
    if (at !== l.was) { const [x, y] = at.split(' '); l.light.setAttribute('x', x); l.light.setAttribute('y', y); l.light.setAttribute('z', lamp.height / .95); l.was = at; }
  }
  if (moving) lamp.raf = requestAnimationFrame(frame);
}
const lampLight = () => { if (lamp.on && !lamp.raf) lamp.raf = requestAnimationFrame(frame); };
function lampStart() {
  if (lamp.on) return;
  const token = (name, fallback) => parseFloat(getComputedStyle(root).getPropertyValue(name)) || fallback;
  lamp.height = token('--l-lamp-height', 420); lamp.slope = token('--l-slope-max', 1.5);
  lamp.trail = token('--l-lamp-trail', 90); lamp.near = token('--l-near-r', 180);
  if (!lamp.x && !lamp.y) { lamp.x = lamp.tx = innerWidth * .2; lamp.y = lamp.ty = -innerHeight * .15; }  // starts where the fixed lamp is
  lamp.on = true; collect(); measure(); lampLight();
}
function lampStop() {
  lamp.on = false;
  root.style.removeProperty('--lx'); root.style.removeProperty('--ly');
  for (const r of lit) { props.forEach(p => r.node.style.removeProperty(p)); r.was = []; }
  lits.forEach(l => { l.svg.style.removeProperty('--l-lit'); l.was = ''; });
}

// The cards are created and re-labelled by app.js: re-collect on new nodes, re-bleed on state changes.
let pending = 0;
new MutationObserver(list => {
  for (const m of list) for (const node of m.addedNodes) if (node.matches?.('.machine')) sweep.observe(node, {attributeFilter: ['data-open'], attributeOldValue: true});
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    if (root.dataset.light === 'off') return;
    bleed();
    if (lamp.on) { collect(); measure(); lampLight(); }
  });
}).observe(document.getElementById('main') || cardsHost, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'hidden']});

addEventListener('pointermove', e => { if (e.pointerType !== 'touch') { lamp.tx = e.clientX; lamp.ty = e.clientY; lampLight(); } }, {passive: true});
addEventListener('scroll', () => { lamp.sx = scrollX; lamp.sy = scrollY; lampLight(); }, {passive: true});
if ('ResizeObserver' in window) new ResizeObserver(() => {
  if (root.dataset.light !== 'off') bleed();
  if (lamp.on) { measure(); lampLight(); }
}).observe(document.body);
addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'l' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  off = !off; mode();
});
still.addEventListener('change', mode);
['(pointer: coarse)', '(max-width: 700px)'].forEach(q => matchMedia(q).addEventListener('change', mode));
mode();
