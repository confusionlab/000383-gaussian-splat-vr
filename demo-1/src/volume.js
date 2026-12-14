import * as THREE from 'three';

const attributes = { position: 3, normal: 3, uv: 2, skinIndex: 4, skinWeight: 4, aSeed: 1, aSurfaceColor: 3 };
const magic = 0x564f4c31;

export function encodeVolume(samples) {
  const count = samples.position.length / 3;
  const buffer = new ArrayBuffer(16 + count * 20 * 4);
  new Uint32Array(buffer, 0, 4).set([magic, 1, count, 20]);
  let offset = 16;
  for (const name of Object.keys(attributes)) {
    new Float32Array(buffer, offset, samples[name].length).set(samples[name]);
    offset += samples[name].byteLength;
  }
  return buffer;
}

export function decodeVolume(buffer) {
  if (buffer.byteLength < 16) throw new Error('Invalid volume data');
  const header = new Uint32Array(buffer, 0, 4), count = header[2];
  if (header[0] !== magic || header[1] !== 1 || header[3] !== 20 || buffer.byteLength !== 16 + count * 80) throw new Error('Invalid volume data');
  const samples = {};
  let offset = 16;
  for (const [name, size] of Object.entries(attributes)) {
    samples[name] = new THREE.BufferAttribute(new Float32Array(buffer, offset, count * size), size);
    offset += count * size * 4;
  }
  return samples;
}

// Bake interior points between pairs of actual mesh intersections. A Y/Z grid
// accelerates X-ray queries and weights cells by their enclosed volume. Every
// sample gets a fresh ray and interpolated skin weights from both boundaries.
export function sampleVolume(source, count, ny = 256, nz = 128) {
  source.computeBoundingBox();
  const { min, max } = source.boundingBox;
  const dy = (max.y - min.y) / ny, dz = (max.z - min.z) / nz;
  const position = source.attributes.position, index = source.index;
  const bins = Array.from({ length: ny * nz }, () => []), triangles = [];
  const clampY = y => Math.max(0, Math.min(ny - 1, Math.floor((y - min.y) / dy)));
  const clampZ = z => Math.max(0, Math.min(nz - 1, Math.floor((z - min.z) / dz)));
  for (let f = 0; f < (index?.count || position.count); f += 3) {
    const ids = [0, 1, 2].map(i => index ? index.getX(f + i) : f + i);
    const p = ids.map(id => [position.getX(id), position.getY(id), position.getZ(id)]);
    const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = p;
    const denominator = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    if (Math.abs(denominator) < 1e-12) continue;
    const id = triangles.length;
    triangles.push({ ids, ax, ay, az, bx, by, bz, cx, cy, cz, inverse: 1 / denominator });
    for (let y = clampY(Math.min(ay, by, cy)); y <= clampY(Math.max(ay, by, cy)); y++) {
      for (let z = clampZ(Math.min(az, bz, cz)); z <= clampZ(Math.max(az, bz, cz)); z++) bins[y * nz + z].push(id);
    }
  }
  const hitsAt = (y, z) => {
    const hits = [];
    for (const id of bins[clampY(y) * nz + clampZ(z)]) {
      const t = triangles[id];
      const v = ((y - t.ay) * (t.cz - t.az) - (z - t.az) * (t.cy - t.ay)) * t.inverse;
      const w = ((t.by - t.ay) * (z - t.az) - (t.bz - t.az) * (y - t.ay)) * t.inverse;
      const u = 1 - v - w;
      if (u < -1e-8 || v < -1e-8 || w < -1e-8) continue;
      hits.push({ x: u * t.ax + v * t.bx + w * t.cx, ids: t.ids, bary: [u, v, w] });
    }
    hits.sort((a, b) => a.x - b.x);
    return hits.filter((hit, i) => !i || hit.x - hits[i - 1].x > 1e-6);
  };
  const lengthOf = hits => {
    let length = 0;
    for (let i = 0; i + 1 < hits.length; i += 2) length += hits[i + 1].x - hits[i].x;
    return length;
  };
  const cells = [], cumulative = [];
  let total = 0;
  for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    const length = lengthOf(hitsAt(min.y + (y + 0.5) * dy, min.z + (z + 0.5) * dz));
    if (length <= 1e-6) continue;
    cells.push([y, z]);
    cumulative.push(total += length);
  }
  if (!total) throw new Error('The mesh has no enclosed volume');
  const samples = Object.fromEntries(Object.entries(attributes).map(([name, size]) => [name, new Float32Array(count * size)]));
  const random = THREE.MathUtils.seededRandom;
  random(3832);
  let meanDepth = 0, attempts = 0;
  for (let i = 0; i < count;) {
    if (++attempts > count * 100) throw new Error('Could not fill the mesh interior');
    const pick = random() * total;
    let lo = 0, hi = cumulative.length - 1;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (pick > cumulative[mid]) lo = mid + 1; else hi = mid; }
    const [row, column] = cells[lo];
    const y = min.y + (row + random()) * dy, z = min.z + (column + random()) * dz;
    const hits = hitsAt(y, z), length = lengthOf(hits);
    if (length <= 1e-6) continue;
    let distance = random() * length, pair = 0;
    while (pair + 3 < hits.length && distance > hits[pair + 1].x - hits[pair].x) {
      distance -= hits[pair + 1].x - hits[pair].x;
      pair += 2;
    }
    const left = hits[pair], right = hits[pair + 1];
    const span = right.x - left.x;
    if (span <= 1e-6) continue;
    const blend = Math.max(0.001, Math.min(0.999, distance / span));
    samples.position.set([left.x + span * blend, y, z], i * 3);
    meanDepth += span * Math.min(blend, 1 - blend);
    const boundary = blend < 0.5 ? left : right;
    for (const [name, sourceName] of [['normal', 'normal'], ['uv', 'uv'], ['aSurfaceColor', 'color']]) {
      const size = attributes[name], attribute = source.attributes[sourceName];
      for (let axis = 0; axis < size; axis++) {
        samples[name][i * size + axis] = attribute
          ? boundary.ids.reduce((sum, id, v) => sum + attribute.getComponent(id, axis) * boundary.bary[v], 0)
          : name === 'aSurfaceColor' ? 1 : 0;
      }
    }
    const influences = new Map();
    for (const [hit, mix] of [[left, 1 - blend], [right, blend]]) for (let v = 0; v < 3; v++) {
      for (let joint = 0; joint < 4; joint++) {
        const bone = source.attributes.skinIndex.getComponent(hit.ids[v], joint);
        const weight = source.attributes.skinWeight.getComponent(hit.ids[v], joint) * hit.bary[v] * mix;
        influences.set(bone, (influences.get(bone) || 0) + weight);
      }
    }
    const strongest = [...influences].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const weightSum = strongest.reduce((sum, entry) => sum + entry[1], 0);
    if (weightSum <= 0) throw new Error('Volume sample has no skeletal weights');
    strongest.forEach(([bone, weight], j) => { samples.skinIndex[i * 4 + j] = bone; samples.skinWeight[i * 4 + j] = weight / weightSum; });
    samples.aSeed[i] = random();
    i++;
  }
  return { samples, stats: { count, attempts, cells: cells.length, estimatedVolume: total * dy * dz, meanDepth: meanDepth / count } };
}
