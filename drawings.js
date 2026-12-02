// The line drawing of each kind of machine. They come from the portfolio (its assets/scene.css): one
// scale, lines of 2px, each cropped to its own width so that it lines up with the text under it.
import {svg} from './dom.js';

const DEVICES = {
  ark: ['13 6 134 98', `
    <rect x="14" y="52" width="132" height="24" rx="5"/>
    <path d="M14 62h132M28 76v7M132 76v7"/>
    <path class="port" d="M24 66h12v6H24z"/>
    <circle class="led" cx="130" cy="69" r="4"/>`],
  atlas: ['17 6 126 98', `
    <rect x="32" y="12" width="96" height="66" rx="6"/>
    <path d="M18 88h124l-8 10H26z"/>
    <rect x="46" y="28" width="30" height="34" rx="3"/>
    <rect x="84" y="28" width="30" height="34" rx="3"/>
    <circle class="led" cx="80" cy="93" r="3"/>`],
  desk: ['49 6 62 98', `
    <rect x="50" y="10" width="60" height="88" rx="5"/>
    <circle cx="80" cy="42" r="17"/>
    <circle cx="80" cy="42" r="4"/>
    <path d="M62 74h36M62 82h20"/>
    <circle class="led" cx="97" cy="87" r="4"/>`],
  laptop: ['17 6 126 98', `
    <rect class="lid" x="32" y="12" width="96" height="72" rx="6"/>
    <path d="M18 88h124l-8 10H26z"/>
    <path class="prompt" d="M46 34l8 7-8 7"/>
    <path class="prompt" d="M62 49h14"/>
    <circle class="led" cx="80" cy="93" r="3"/>`],
  spark: ['29 6 102 98', `
    <rect x="30" y="26" width="100" height="58" rx="5"/>
    <path d="M42 26v-9M55 26v-9M68 26v-9M81 26v-9M94 26v-9M107 26v-9M42 84v9M55 84v9M68 84v9M81 84v9M94 84v9M107 84v9"/>
    <rect x="42" y="38" width="38" height="34" rx="2"/>
    <path d="M96 38h22v7H96v7h22v7H96"/>
    <circle class="led" cx="118" cy="73" r="4"/>`],
  phone: ['55 6 50 98', `
    <rect x="56" y="10" width="48" height="88" rx="8"/>
    <path d="M74 19h12"/>
    <circle class="led" cx="80" cy="87" r="4"/>`]
};

export function drawing(icon) {
  const [viewBox, shapes] = DEVICES[icon] || DEVICES.ark;
  const node = svg('art', viewBox, shapes.replace(/\n\s*/g, ''));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
