/** Minimal binary min-heap keyed on (f, g) for deterministic A* ordering. */
export interface HeapItem<T> {
  f: number;
  g: number;
  value: T;
}

export class MinHeap<T> {
  private items: HeapItem<T>[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: HeapItem<T>): void {
    this.items.push(item);
    this.up(this.items.length - 1);
  }

  pop(): HeapItem<T> | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      this.down(0);
    }
    return top;
  }

  private less(a: HeapItem<T>, b: HeapItem<T>): boolean {
    return a.f < b.f || (a.f === b.f && a.g < b.g);
  }

  private up(i: number): void {
    const items = this.items;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(items[i], items[p])) break;
      [items[i], items[p]] = [items[p], items[i]];
      i = p;
    }
  }

  private down(i: number): void {
    const items = this.items;
    const n = items.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(items[l], items[m])) m = l;
      if (r < n && this.less(items[r], items[m])) m = r;
      if (m === i) break;
      [items[i], items[m]] = [items[m], items[i]];
      i = m;
    }
  }
}
