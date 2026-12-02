// Turns the measurements of the last hour into the lines of a graph.

const MOST_POINTS = 240;

// Gives [time, value] pairs. A missing measurement keeps its place, with null as its value.
export function series(history, key) {
  const times = Array.isArray(history?.t) ? history.t : [];
  const values = Array.isArray(history?.[key]) ? history[key] : [];
  const count = Math.min(times.length, values.length, MOST_POINTS);
  if (count === 0) return [];

  const lastValues = values.slice(-count);
  return times.slice(-count)
    .map((seconds, index) => [seconds * 1_000, Number.isFinite(lastValues[index]) ? lastValues[index] : null])
    .filter(([time]) => Number.isFinite(time));
}

// The path of an SVG line inside a box of this size. A null value breaks the line.
export function linePath(points, width, height, min = 0, max = 100) {
  if (points.length < 2) return '';

  const start = points[0][0];
  const span = Math.max(1, points.at(-1)[0] - start);
  const range = Math.max(1e-9, max - min);

  let path = '';
  let isDrawing = false;
  for (const [time, value] of points) {
    if (value === null) {
      isDrawing = false;
      continue;
    }

    const inside = Math.min(max, Math.max(min, value));
    const x = (time - start) / span * width;
    const y = height - (inside - min) / range * height;
    path += `${isDrawing ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    isDrawing = true;
  }
  return path;
}
