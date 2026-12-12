// Bộ sinh số ngẫu nhiên có seed (mulberry32) — cùng seed luôn cho cùng dữ liệu, trên mọi máy.
// Giữ nguyên thuật toán của dxa-analytics/src/demo/generator.ts để 5 bảng gốc khớp từng dòng.

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  private next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  u(): number {
    return this.next();
  }
  between(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.between(a, b + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  normal(): number {
    const u = Math.max(this.next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
  /** Phân phối log-chuẩn quanh trung vị `median`, độ lệch `sigma`. */
  lognormal(median: number, sigma: number): number {
    return median * Math.exp(sigma * this.normal());
  }
  pick<T>(weights: [T, number][]): T {
    const total = weights.reduce((s, [, w]) => s + w, 0);
    let r = this.next() * total;
    for (const [v, w] of weights) if ((r -= w) <= 0) return v;
    return weights[weights.length - 1][0];
  }
  /** Chọn đều một phần tử. */
  one<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
  /** Chọn nhanh trên mảng trọng số cộng dồn (tìm kiếm nhị phân). */
  pickCum<T>(items: T[], cum: number[]): T {
    const r = this.next() * cum[cum.length - 1];
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return items[lo];
  }
  poisson(lambda: number): number {
    if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * this.normal()));
    const l = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= this.next();
    } while (p > l);
    return k - 1;
  }
}

/** Seed con cho từng miền dữ liệu: thêm bảng mới không làm lệch chuỗi ngẫu nhiên của bảng cũ. */
export function subSeed(seed: number, stream: string): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < stream.length; i++) h = Math.imul(h ^ stream.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function cumulative(weights: number[]): number[] {
  const out: number[] = [];
  weights.reduce((s, w) => (out.push(s + w), s + w), 0);
  return out;
}
