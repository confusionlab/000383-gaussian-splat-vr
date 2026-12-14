export const OPACITY_CURVE_SAMPLES = 256;
// Saved Main-1 curve, kept at its original precision.
export const DEFAULT_OPACITY_CURVE = Object.freeze([
  [0, 1],
  [0.046189884148021734, 0.6593005816141765],
  [0.3183566178425704, 0.11748510996500651],
  [0.7000842708172185, 0.06636136372884115],
  [1, 0.047767893473307295],
].map(point => Object.freeze(point)));

const clamp = value => Math.max(0, Math.min(1, value));

export function normalizeOpacityCurve(value) {
  if (!Array.isArray(value) || value.some(point => !Array.isArray(point) || point.length !== 2
    || point.some(coordinate => typeof coordinate !== 'number' || !Number.isFinite(coordinate)))) {
    return DEFAULT_OPACITY_CURVE.map(point => [...point]);
  }
  const points = value.map(([x, y]) => [clamp(x), clamp(y)]).sort((a, b) => a[0] - b[0]);
  const unique = [];
  for (const point of points) {
    if (unique.length && point[0] - unique.at(-1)[0] < 0.00001) unique[unique.length - 1] = point;
    else unique.push(point);
  }
  return unique;
}

// Shape-preserving cubic interpolation: smooth joins without opacity spikes
// between points. Values outside the first/last point hold their endpoint.
export function opacitySampler(value) {
  const points = normalizeOpacityCurve(value), n = points.length;
  if (n < 2) return () => n ? points[0][1] : 1;
  const h = [], slope = [], tangent = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) {
    h.push(points[i + 1][0] - points[i][0]);
    slope.push((points[i + 1][1] - points[i][1]) / h[i]);
  }
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    tangent[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
  }
  const end = (h0, h1, d0, d1) => {
    const t = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (t * d0 <= 0) return 0;
    return d0 * d1 < 0 && Math.abs(t) > Math.abs(3 * d0) ? 3 * d0 : t;
  };
  tangent[0] = n === 2 ? slope[0] : end(h[0], h[1], slope[0], slope[1]);
  tangent[n - 1] = n === 2 ? slope[0] : end(h[n - 2], h[n - 3], slope[n - 2], slope[n - 3]);
  return age => {
    if (age <= points[0][0]) return points[0][1];
    if (age >= points[n - 1][0]) return points[n - 1][1];
    let lo = 0, hi = n - 2;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (age > points[mid + 1][0]) lo = mid + 1; else hi = mid; }
    const t = (age - points[lo][0]) / h[lo], t2 = t * t, t3 = t2 * t;
    return clamp((2 * t3 - 3 * t2 + 1) * points[lo][1] + (t3 - 2 * t2 + t) * h[lo] * tangent[lo]
      + (-2 * t3 + 3 * t2) * points[lo + 1][1] + (t3 - t2) * h[lo] * tangent[lo + 1]);
  };
}

export function opacityCurveTexture(value) {
  const sample = opacitySampler(value), data = new Uint8Array(OPACITY_CURVE_SAMPLES * 4);
  for (let i = 0; i < OPACITY_CURVE_SAMPLES; i++) {
    const opacity = Math.round(sample(i / (OPACITY_CURVE_SAMPLES - 1)) * 255);
    data.set([opacity, opacity, opacity, 255], i * 4);
  }
  return data;
}

export function sampleOpacityTexture(data, age) {
  const x = clamp(age) * (data.length / 4 - 1), lo = Math.floor(x), hi = Math.ceil(x);
  return (data[lo * 4] * (1 - (x - lo)) + data[hi * 4] * (x - lo)) / 255;
}
