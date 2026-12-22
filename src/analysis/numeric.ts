/**
 * Numerical primitives from Praat 6.1.38 (melder/NUMinterpol.cpp, dwsys/NUM2.cpp),
 * the version bundled with praat-parselmouth 0.4.7.
 *
 * Praat is (C) Paul Boersma and David Weenink, GPL-3.0-or-later. This file is a
 * TypeScript translation and stays under the same licence.
 *
 * Praat indexes from 1. Here arrays are 0-based, but `x` positions passed to and
 * returned from these functions keep Praat's 1-based convention.
 */

const SQRT_EPS = Math.sqrt(2.220446049250313e-16);
const GOLDEN = 1 - 0.6180339887498949;

/** Windowed-sinc interpolation of `y` at 1-based position `x`. */
export function interpolateSinc(y: Float64Array, x: number, maxDepth: number): number {
  const size = y.length;
  if (size < 1) return NaN;
  const midleft = Math.floor(x);
  const midright = midleft + 1;
  if (x < 1) return y[0];
  if (x > size) return y[size - 1];
  if (x === midleft) return y[midleft - 1];

  if (maxDepth > midright - 1) maxDepth = midright - 1;
  if (maxDepth > size - midleft) maxDepth = size - midleft;
  if (maxDepth <= 0) return y[Math.floor(x + 0.5) - 1];
  if (maxDepth === 1) return y[midleft - 1] + (x - midleft) * (y[midright - 1] - y[midleft - 1]);
  if (maxDepth === 2) {
    const yl = y[midleft - 1];
    const yr = y[midright - 1];
    const dyl = 0.5 * (yr - y[midleft - 2]);
    const dyr = 0.5 * (y[midright] - yl);
    const fil = x - midleft;
    const fir = midright - x;
    return yl * fir + yr * fil - fil * fir * (0.5 * (dyr - dyl) + (fil - 0.5) * (dyl + dyr - 2 * (yr - yl)));
  }

  const left = midright - maxDepth;
  const right = midleft + maxDepth;
  let result = 0;

  let a = Math.PI * (x - midleft);
  let halfsina = 0.5 * Math.sin(a);
  let aa = a / (x - left + 1);
  let daa = Math.PI / (x - left + 1);
  let cosaa = Math.cos(aa);
  let sinaa = Math.sin(aa);
  let cosdaa = Math.cos(daa);
  let sindaa = Math.sin(daa);
  for (let ix = midleft; ix >= left; ix -= 1) {
    result += y[ix - 1] * (halfsina / a) * (1 + cosaa);
    a += Math.PI;
    const help = cosaa * cosdaa - sinaa * sindaa;
    sinaa = cosaa * sindaa + sinaa * cosdaa;
    cosaa = help;
    halfsina = -halfsina;
  }

  a = Math.PI * (midright - x);
  halfsina = 0.5 * Math.sin(a);
  aa = a / (right - x + 1);
  daa = Math.PI / (right - x + 1);
  cosaa = Math.cos(aa);
  sinaa = Math.sin(aa);
  cosdaa = Math.cos(daa);
  sindaa = Math.sin(daa);
  for (let ix = midright; ix <= right; ix += 1) {
    result += y[ix - 1] * (halfsina / a) * (1 + cosaa);
    a += Math.PI;
    const help = cosaa * cosdaa - sinaa * sindaa;
    sinaa = cosaa * sindaa + sinaa * cosdaa;
    cosaa = help;
    halfsina = -halfsina;
  }
  return result;
}

/** Brent minimisation on [a, b]. */
function minimizeBrent(f: (x: number) => number, a: number, b: number, tol: number): { x: number; fx: number } {
  let v = a + GOLDEN * (b - a);
  let fv = f(v);
  let x = v;
  let w = v;
  let fx = fv;
  let fw = fv;
  for (let iter = 1; iter <= 60; iter += 1) {
    const middle = (a + b) / 2;
    const tolAct = SQRT_EPS * Math.abs(x) + tol / 3;
    if (Math.abs(x - middle) + (b - a) / 2 <= 2 * tolAct) return { x, fx };

    let step = GOLDEN * (x < middle ? b - x : a - x);
    if (Math.abs(x - w) >= tolAct) {
      const t = (x - w) * (fx - fv);
      let q = (x - v) * (fx - fw);
      let p = (x - v) * q - (x - w) * t;
      q = 2 * (q - t);
      if (q > 0) p = -p;
      else q = -q;
      if (Math.abs(p) < Math.abs(step * q) && p > q * (a - x + 2 * tolAct) && p < q * (b - x - 2 * tolAct)) {
        step = p / q;
      }
    }
    if (Math.abs(step) < tolAct) step = step > 0 ? tolAct : -tolAct;

    const t = x + step;
    const ft = f(t);
    if (ft <= fx) {
      if (t < x) b = x;
      else a = x;
      v = w;
      w = x;
      x = t;
      fv = fw;
      fw = fx;
      fx = ft;
    } else {
      if (t < x) a = t;
      else b = t;
      if (ft <= fw || w === x) {
        v = w;
        w = t;
        fv = fw;
        fw = ft;
      } else if (ft <= fv || v === x || v === w) {
        v = t;
        fv = ft;
      }
    }
  }
  return { x, fx };
}

/** Refine a local maximum near 1-based index `ixmid` by sinc interpolation. */
export function improveMaximum(y: Float64Array, ixmid: number, depth: number): { x: number; y: number } {
  if (ixmid <= 1) return { x: 1, y: y[0] };
  if (ixmid >= y.length) return { x: y.length, y: y[y.length - 1] };
  const best = minimizeBrent((x) => -interpolateSinc(y, x, depth), ixmid - 1, ixmid + 1, 1e-10);
  return { x: best.x, y: -best.fx };
}

/** Modified Bessel function I0 (Abramowitz & Stegun 9.8.1-2, as in Praat). */
export function besselI0(value: number): number {
  const x = Math.abs(value);
  if (x < 3.75) {
    const t = (x / 3.75) ** 2;
    return 1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813)))));
  }
  const t = 3.75 / x;
  return (
    (Math.exp(x) / Math.sqrt(x)) *
    (0.39894228 +
      t * (0.01328592 +
        t * (0.00225319 +
          t * (-0.00157565 +
            t * (0.00916281 + t * (-0.02057706 + t * (0.02635537 + t * (-0.01647633 + t * 0.00392377))))))))
  );
}

/** In-place radix-2 complex FFT with cached twiddles. */
class ComplexFft {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;

  constructor(readonly n: number) {
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i += 1) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i += 1) {
      this.rev[i] = bits === 0 ? 0 : (this.rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
    }
  }

  /** sign = -1 for forward, +1 for (unscaled) inverse. */
  transform(re: Float64Array, im: Float64Array, sign: -1 | 1) {
    const { n, cos, sin, rev } = this;
    for (let i = 0; i < n; i += 1) {
      const j = rev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const stride = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, t = 0; k < half; k += 1, t += stride) {
          const wr = cos[t];
          const wi = sign * sin[t];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

/** FFT of real input of even power-of-two length n, through a half-size complex FFT. */
export class RealFft {
  readonly re: Float64Array;
  readonly im: Float64Array;
  private readonly half: ComplexFft;
  private readonly zr: Float64Array;
  private readonly zi: Float64Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly mirrored: Float64Array;

  constructor(readonly n: number) {
    const h = n / 2;
    this.half = new ComplexFft(h);
    this.re = new Float64Array(h + 1);
    this.im = new Float64Array(h + 1);
    this.zr = new Float64Array(h);
    this.zi = new Float64Array(h);
    this.cos = new Float64Array(h + 1);
    this.sin = new Float64Array(h + 1);
    this.mirrored = new Float64Array(n);
    for (let k = 0; k <= h; k += 1) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / n);
      this.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
  }

  /** Spectrum bins 0..n/2 land in `re` / `im`. */
  forward(x: Float64Array) {
    const h = this.n / 2;
    const { zr, zi, re, im, cos, sin } = this;
    for (let i = 0; i < h; i += 1) {
      zr[i] = x[2 * i];
      zi[i] = x[2 * i + 1];
    }
    this.half.transform(zr, zi, -1);
    for (let k = 0; k <= h; k += 1) {
      const a = k === h ? 0 : k;
      const b = k === 0 || k === h ? 0 : h - k;
      const er = 0.5 * (zr[a] + zr[b]);
      const ei = 0.5 * (zi[a] - zi[b]);
      const or = 0.5 * (zi[a] + zi[b]);
      const oi = -0.5 * (zr[a] - zr[b]);
      re[k] = er + cos[k] * or + sin[k] * oi;
      im[k] = ei + cos[k] * oi - sin[k] * or;
    }
  }

  /** Inverse of `forward` from the current `re` / `im`, scaled by 1/n. */
  inverse(out: Float64Array) {
    const h = this.n / 2;
    const { zr, zi, re, im, cos, sin } = this;
    for (let k = 0; k < h; k += 1) {
      const er = 0.5 * (re[k] + re[h - k]);
      const ei = 0.5 * (im[k] - im[h - k]);
      const dr = 0.5 * (re[k] - re[h - k]);
      const di = 0.5 * (im[k] + im[h - k]);
      const or = dr * cos[k] - di * sin[k];
      const oi = dr * sin[k] + di * cos[k];
      zr[k] = er - oi;
      zi[k] = ei + or;
    }
    this.half.transform(zr, zi, 1);
    for (let i = 0; i < h; i += 1) {
      out[2 * i] = zr[i] / h;
      out[2 * i + 1] = zi[i] / h;
    }
  }

  /** Unnormalised circular autocorrelation; lags 0..n/2 land in `out`. */
  autocorrelation(x: Float64Array, out: Float64Array) {
    const h = this.n / 2;
    this.forward(x);
    const { re, im, mirrored } = this;
    for (let k = 0; k <= h; k += 1) {
      const power = re[k] * re[k] + im[k] * im[k];
      mirrored[k] = power;
      if (k > 0 && k < h) mirrored[this.n - k] = power;
    }
    // The power spectrum is real and even, so a second forward FFT inverts it.
    this.forward(mirrored);
    for (let k = 0; k <= h && k < out.length; k += 1) out[k] = re[k];
  }
}

/** numpy.percentile with linear interpolation. */
export function percentile(values: number[], p: number): number {
  const sorted = Float64Array.from(values).sort();
  const rank = (p / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (rank - low) * (sorted[high] - sorted[low]);
}

export function mean(values: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) sum += values[i];
  return sum / values.length;
}

export const clip = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high);

/** numpy.interp for two ascending x points. */
export function interp2(x: number, [x0, x1]: [number, number], [y0, y1]: [number, number]): number {
  if (x <= x0) return y0;
  if (x >= x1) return y1;
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
}
