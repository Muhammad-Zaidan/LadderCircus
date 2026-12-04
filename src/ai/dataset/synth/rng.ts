/** Small seeded random generator (mulberry32) so the synthetic dataset is the same on every run. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
  pick<T>(xs: readonly T[]): T { return xs[Math.floor(this.next() * xs.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  shuffle<T>(xs: readonly T[]): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  sample<T>(xs: readonly T[], k: number): T[] { return this.shuffle(xs).slice(0, k); }
  /** pick by weight: [[value, weight], ...] */
  weighted<T>(xs: readonly (readonly [T, number])[]): T {
    let x = this.next() * xs.reduce((a, [, w]) => a + w, 0);
    for (const [v, w] of xs) { if ((x -= w) < 0) return v; }
    return xs[xs.length - 1][0];
  }
}
