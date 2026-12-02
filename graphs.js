// One hour of processor, memory and temperature, drawn as lines. Pointing at a graph shows the
// reading there.
import {append, element, setStyleVariable, svg} from './dom.js';
import {clockTime, relativeTime} from './format.js';
import {linePath, series} from './graph-lines.js';
import {isNumber} from './values.js';

export const GRAPHS = [
  {key: 'cpu', label: 'CPU', unit: '%', min: 0, max: 100, hot: 90},
  {key: 'memory', label: 'Memory', unit: '%', min: 0, max: 100, hot: 90},
  {key: 'temperature', label: 'Temperature', unit: '°C', min: 20, max: 100, hot: 80}
];

const WIDTH = 240;
const HEIGHT = 56;

// Where the pointer is on each graph, from 0 to 1, so that it survives a redraw.
const pointedAt = new Map();

export function graph(machineId, spec, history) {
  const points = series(history, spec.key);
  const readings = points.filter(([, value]) => value !== null);
  const latest = readings.at(-1)?.[1];
  const latestText = isNumber(latest) ? `${Math.round(latest)}${spec.unit}` : '—';
  const isHot = isNumber(latest) && latest > spec.hot;

  const value = element('b', 'graph-value', latestText);
  const head = append(element('div', 'graph-head'), element('span', 'label', spec.label), value);
  const box = append(element('div', `graph${isHot ? ' hot' : ''}`), head);
  if (readings.length < 2) return append(box, element('p', 'note', 'Not enough samples yet.'));

  const plot = drawPlot(points, spec);
  const cursor = element('span', 'cursor');
  cursor.hidden = true;
  append(plot, cursor);
  append(box, plot, append(element('div', 'graph-axis label'), element('span', '', relativeTime(new Date(points[0][0]).toISOString(), points.at(-1)[0])), element('span', '', 'Now')));

  const key = `${machineId}-${spec.key}`;
  const showReading = fraction => {
    pointedAt.set(key, fraction);
    const start = points[0][0];
    const length = points.at(-1)[0] - start;
    const [at, reading] = closestReading(readings, start + fraction * length);

    setStyleVariable(cursor, '--x', `${((at - start) / Math.max(1, length) * 100).toFixed(2)}%`);
    cursor.hidden = false;
    head.classList?.add('reading');
    value.textContent = `${Math.round(reading)}${spec.unit} at ${clockTime(at)}`;
  };
  const showLatest = () => {
    pointedAt.delete(key);
    cursor.hidden = true;
    head.classList?.remove('reading');
    value.textContent = latestText;
  };

  plot.addEventListener('pointermove', event => {
    const area = plot.getBoundingClientRect?.();
    if (area?.width) showReading(Math.min(1, Math.max(0, (event.clientX - area.left) / area.width)));
  });
  plot.addEventListener('pointerleave', showLatest);
  if (pointedAt.has(key)) showReading(pointedAt.get(key));
  return box;
}

function drawPlot(points, spec) {
  const line = linePath(points, WIDTH, HEIGHT, spec.min, spec.max);
  const grid = `<path class="grid" d="M0 ${HEIGHT}H${WIDTH}" vector-effect="non-scaling-stroke"/>`;
  const plot = svg('plot', `0 0 ${WIDTH} ${HEIGHT}`, `${grid}<path class="line" d="${line}" vector-effect="non-scaling-stroke"/>`);
  plot.setAttribute('preserveAspectRatio', 'none');
  plot.querySelector?.('svg')?.setAttribute('preserveAspectRatio', 'none');
  return plot;
}

function closestReading(readings, at) {
  return readings.reduce((closest, reading) => {
    const isCloser = Math.abs(reading[0] - at) < Math.abs(closest[0] - at);
    return isCloser ? reading : closest;
  }, readings[0]);
}
