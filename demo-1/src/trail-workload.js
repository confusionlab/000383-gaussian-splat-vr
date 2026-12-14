// Conservative allocation history. Failed births may stay in the window, but a
// live particle can never fall out of it, even when rate/lifespan change.
export class TrailWindow {
  constructor(capacity) { this.capacity = capacity; this.reset(); }
  reset() { this.head = 0; this.count = 0; this.batches = []; }
  expire(time) {
    while (this.batches.length && this.batches[0].expires <= time) {
      this.count -= this.batches.shift().count;
    }
  }
  add(count, expires) {
    const start = this.head;
    let excess = Math.max(0, this.count + count - this.capacity);
    while (excess > 0) {
      const batch = this.batches[0], removed = Math.min(excess, batch.count);
      batch.count -= removed; this.count -= removed; excess -= removed;
      if (!batch.count) this.batches.shift();
    }
    if (count) this.batches.push({ count, expires });
    this.count += count; this.head = (this.head + count) % this.capacity;
    return start;
  }
  ranges() { return slotRanges((this.head - this.count + this.capacity) % this.capacity, this.count, this.capacity); }
}

export function slotRanges(start, count, capacity) {
  if (!count) return [];
  const first = Math.min(count, capacity - start);
  return count === first ? [[start, first]] : [[start, first], [0, count - first]];
}

export function rowRanges(ranges, width) {
  const rows = ranges.map(([start, count]) => [Math.floor(start / width), Math.ceil((start + count) / width)])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of rows) {
    if (merged.length && start <= merged.at(-1)[1]) merged.at(-1)[1] = Math.max(merged.at(-1)[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
