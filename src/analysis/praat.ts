/**
 * The parts of Praat 6.1.38 that VoiceGrape's Python version reached through
 * Parselmouth: pitch and harmonicity by autocorrelation, Burg formants,
 * intensity, the cross-correlation point process, local jitter and shimmer.
 *
 * Praat is (C) Paul Boersma and David Weenink, GPL-3.0-or-later. This file is a
 * TypeScript translation of fon/Sound_to_Pitch.cpp, Pitch.cpp,
 * Sound_to_Harmonicity.cpp, Sound_to_Formant.cpp, Sound_to_Intensity.cpp,
 * Pitch_to_PointProcess.cpp, VoiceAnalysis.cpp and AmplitudeTier.cpp, and stays
 * under the same licence.
 *
 * test/parity.test.ts compares it with Parselmouth. Mono only.
 */

import { RealFft, besselI0, improveMaximum, interpolateSinc } from "./numeric";

/** A regularly sampled domain, as Praat's Sampled: x(i) = x1 + (i - 1) dx, i from 1. */
type Sampled = { xmin: number; xmax: number; nx: number; dx: number; x1: number };

export type Sound = Sampled & { z: Float64Array };
export type Pitch = Sampled & { frequency: Float64Array; strength: Float64Array; ceiling: number };
export type Formants = Sampled & { frames: number[][] };
export type Curve = Sampled & { z: Float64Array };

const indexToX = (s: Sampled, i: number) => s.x1 + (i - 1) * s.dx;
const xToIndex = (s: Sampled, x: number) => (x - s.x1) / s.dx + 1;
const lowIndex = (s: Sampled, x: number) => Math.floor(xToIndex(s, x));
const highIndex = (s: Sampled, x: number) => Math.ceil(xToIndex(s, x));
const nearestIndex = (s: Sampled, x: number) => Math.floor(xToIndex(s, x) + 0.5);

export function createSound(samples: ArrayLike<number>, sampleRate: number): Sound {
  const dx = 1 / sampleRate;
  return { xmin: 0, xmax: samples.length / sampleRate, nx: samples.length, dx, x1: 0.5 / sampleRate, z: Float64Array.from(samples) };
}

/** Fits as many frames as possible symmetrically into the sound. */
function shortTermAnalysis(s: Sampled, windowDuration: number, timeStep: number) {
  const duration = s.dx * s.nx;
  if (windowDuration > duration) throw new RangeError("Sound is shorter than the analysis window.");
  const nx = Math.floor((duration - windowDuration) / timeStep) + 1;
  const mid = s.x1 - 0.5 * s.dx + 0.5 * duration;
  // Frame centres often fall exactly on a sample boundary (44.1 kHz with 10 ms
  // steps), so keep Praat's order of operations: rounding decides the side.
  const framesDuration = nx * timeStep;
  return { nx, x1: mid - 0.5 * framesDuration + 0.5 * timeStep };
}

/** Linear interpolation between samples; undefined samples (NaN) are skipped as in Praat. */
function valueAtX(s: Sampled, x: number, sample: (i: number) => number): number {
  if (x < s.xmin || x > s.xmax) return NaN;
  const real = xToIndex(s, x);
  const left = Math.floor(real);
  let phase = real - left;
  let near = left;
  let far = left + 1;
  if (phase >= 0.5) {
    near = left + 1;
    far = left;
    phase = 1 - phase;
  }
  if (near < 1 || near > s.nx) return NaN;
  const nearValue = sample(near);
  if (Number.isNaN(nearValue) || far < 1 || far > s.nx) return nearValue;
  const farValue = sample(far);
  return Number.isNaN(farValue) ? nearValue : nearValue + phase * (farValue - nearValue);
}

// --- pitch ------------------------------------------------------------------

type PitchOptions = {
  timeStep: number;
  minimumPitch: number;
  periodsPerWindow: number;
  maxCandidates: number;
  gaussian: boolean;
  silenceThreshold: number;
  voicingThreshold: number;
  octaveCost: number;
  octaveJumpCost: number;
  voicedUnvoicedCost: number;
  ceiling: number;
};

type Frame = { intensity: number; frequency: number[]; strength: number[] };

function pitchByAutocorrelation(sound: Sound, options: PitchOptions): Pitch {
  const { z, dx, nx } = sound;
  const { minimumPitch, voicingThreshold, octaveCost, gaussian } = options;
  let { periodsPerWindow } = options;
  const ceiling = Math.min(options.ceiling, 0.5 / dx);
  const maxCandidates = Math.max(options.maxCandidates, Math.floor(options.ceiling / minimumPitch));
  const dt = options.timeStep > 0 ? options.timeStep : periodsPerWindow / minimumPitch / 4;
  if (gaussian) periodsPerWindow *= 2;
  const peakDepth = gaussian ? 700 : 70;
  const interpolationDepth = gaussian ? 0.25 : 0.5;

  const periodSamples = Math.floor(1 / dx / minimumPitch);
  const halfPeriodSamples = Math.floor(periodSamples / 2) + 1;
  const windowDuration = periodsPerWindow / minimumPitch;
  const halfWindow = Math.floor(Math.floor(windowDuration / dx) / 2) - 1;
  if (halfWindow < 2) throw new RangeError("Analysis window too short.");
  const windowSamples = halfWindow * 2;
  const maximumLag = Math.min(Math.floor(windowSamples / periodsPerWindow) + 2, windowSamples);

  const { nx: frameCount, x1 } = shortTermAnalysis(sound, windowDuration, dt);

  let total = 0;
  for (let i = 0; i < nx; i += 1) total += z[i];
  const average = total / nx;
  let globalPeak = 0;
  for (let i = 0; i < nx; i += 1) globalPeak = Math.max(globalPeak, Math.abs(z[i] - average));

  const base = { xmin: sound.xmin, xmax: sound.xmax, nx: frameCount, dx: dt, x1, ceiling };
  if (globalPeak === 0) {
    return { ...base, frequency: new Float64Array(frameCount), strength: new Float64Array(frameCount) };
  }

  let fftSize = 1;
  while (fftSize < windowSamples * (1 + interpolationDepth)) fftSize *= 2;
  const fft = new RealFft(fftSize);
  const window = new Float64Array(windowSamples);
  const edge = Math.exp(-12);
  const imid = 0.5 * (windowSamples + 1);
  for (let i = 1; i <= windowSamples; i += 1) {
    window[i - 1] = gaussian
      ? (Math.exp((-48 * (i - imid) * (i - imid)) / (windowSamples + 1) / (windowSamples + 1)) - edge) / (1 - edge)
      : 0.5 - 0.5 * Math.cos((i * 2 * Math.PI) / (windowSamples + 1));
  }
  const frame = new Float64Array(fftSize);
  frame.set(window);
  const windowR = new Float64Array(fftSize / 2 + 1);
  fft.autocorrelation(frame, windowR);
  const windowR0 = windowR[0];
  for (let i = 0; i < windowR.length; i += 1) windowR[i] /= windowR0;

  const maxInterpolationLag = Math.floor(windowSamples * interpolationDepth);
  const ac = new Float64Array(fftSize / 2 + 1);
  // r(lag) for lag in [-maxInterpolationLag, maxInterpolationLag]
  const r = new Float64Array(2 * maxInterpolationLag + 1);
  const zero = maxInterpolationLag;
  const lagOfCandidate: number[] = [];

  const frames: Frame[] = [];
  for (let iframe = 1; iframe <= frameCount; iframe += 1) {
    const left = lowIndex(sound, x1 + (iframe - 1) * dt);
    const right = left + 1;

    let localMean = 0;
    for (let i = Math.max(1, right - periodSamples); i <= Math.min(nx, left + periodSamples); i += 1) localMean += z[i - 1];
    localMean /= 2 * periodSamples;

    frame.fill(0);
    for (let j = 0, i = right - halfWindow; j < windowSamples; j += 1, i += 1) {
      frame[j] = i >= 1 && i <= nx ? (z[i - 1] - localMean) * window[j] : 0;
    }

    let localPeak = 0;
    const peakStart = Math.max(1, halfWindow + 1 - halfPeriodSamples);
    const peakEnd = Math.min(windowSamples, halfWindow + halfPeriodSamples);
    for (let j = peakStart; j <= peakEnd; j += 1) localPeak = Math.max(localPeak, Math.abs(frame[j - 1]));

    // Candidate 0 is "voiceless" and always present.
    const candidates: Frame = {
      intensity: localPeak > globalPeak ? 1 : localPeak / globalPeak,
      frequency: [0],
      strength: [0],
    };
    frames.push(candidates);
    if (localPeak === 0) continue;

    fft.autocorrelation(frame, ac);
    r[zero] = 1;
    for (let i = 1; i <= maxInterpolationLag; i += 1) {
      r[zero - i] = r[zero + i] = ac[i] / (ac[0] * windowR[i]);
    }

    lagOfCandidate.length = 1;
    for (let i = 2; i < maximumLag && i < maxInterpolationLag; i += 1) {
      const here = r[zero + i];
      const before = r[zero + i - 1];
      const after = r[zero + i + 1];
      if (!(here > 0.5 * voicingThreshold && here > before && here >= after)) continue;
      const dr = 0.5 * (after - before);
      const d2r = 2 * here - before - after;
      const frequency = 1 / dx / (i + dr / d2r);
      let strength = interpolateSinc(r, 1 / dx / frequency + maxInterpolationLag + 1, 30);
      if (strength > 1) strength = 1 / strength;

      let place = 0;
      if (candidates.frequency.length < maxCandidates) {
        place = candidates.frequency.length;
      } else {
        let weakest = 2;
        for (let k = 1; k < maxCandidates; k += 1) {
          const local = candidates.strength[k] - octaveCost * Math.log2(minimumPitch / candidates.frequency[k]);
          if (local < weakest) {
            weakest = local;
            place = k;
          }
        }
        if (strength - octaveCost * Math.log2(minimumPitch / frequency) <= weakest) place = 0;
      }
      if (place > 0) {
        candidates.frequency[place] = frequency;
        candidates.strength[place] = strength;
        lagOfCandidate[place] = i;
      }
    }

    for (let k = 1; k < candidates.frequency.length; k += 1) {
      const depth = candidates.frequency[k] > 0.3 / dx ? 700 : peakDepth;
      const best = improveMaximum(r, lagOfCandidate[k] + maxInterpolationLag + 1, depth);
      candidates.frequency[k] = 1 / dx / (best.x - maxInterpolationLag - 1);
      candidates.strength[k] = best.y > 1 ? 1 / best.y : best.y;
    }
  }

  const path = findPath(frames, { ...options, ceiling, timeStep: dt });
  const frequency = new Float64Array(frameCount);
  const strength = new Float64Array(frameCount);
  frames.forEach((f, i) => {
    frequency[i] = f.frequency[path[i]];
    strength[i] = f.strength[path[i]];
  });
  return { ...base, frequency, strength };
}

/** Viterbi search for the cheapest path through the candidates of all frames. */
function findPath(frames: Frame[], options: PitchOptions): number[] {
  const { silenceThreshold, voicingThreshold, octaveCost, ceiling } = options;
  const correction = 0.01 / options.timeStep;
  const octaveJumpCost = options.octaveJumpCost * correction;
  const voicedUnvoicedCost = options.voicedUnvoicedCost * correction;
  const isVoiced = (f: number) => f > 0 && f < ceiling;

  const delta = frames.map((frame) => {
    const unvoiced =
      voicingThreshold +
      Math.max(0, silenceThreshold <= 0 ? 0 : 2 - frame.intensity / (silenceThreshold / (1 + voicingThreshold)));
    return frame.frequency.map((f, k) =>
      isVoiced(f) ? frame.strength[k] - octaveCost * Math.log2(ceiling / f) : unvoiced,
    );
  });
  const psi = frames.map((frame) => new Array<number>(frame.frequency.length).fill(0));

  for (let i = 1; i < frames.length; i += 1) {
    const previous = frames[i - 1].frequency;
    const current = frames[i].frequency;
    for (let k2 = 0; k2 < current.length; k2 += 1) {
      let maximum = -1e30;
      let place = 0;
      for (let k1 = 0; k1 < previous.length; k1 += 1) {
        const voiced1 = isVoiced(previous[k1]);
        const voiced2 = isVoiced(current[k2]);
        const cost =
          voiced1 !== voiced2
            ? voicedUnvoicedCost
            : voiced1
              ? octaveJumpCost * Math.abs(Math.log2(previous[k1] / current[k2]))
              : 0;
        const value = delta[i - 1][k1] - cost + delta[i][k2];
        if (value > maximum) {
          maximum = value;
          place = k1;
        }
      }
      delta[i][k2] = maximum;
      psi[i][k2] = place;
    }
  }

  const last = delta[delta.length - 1];
  let place = 0;
  for (let k = 1; k < last.length; k += 1) if (last[k] > last[place]) place = k;
  const path = new Array<number>(frames.length);
  for (let i = frames.length - 1; i >= 0; i -= 1) {
    path[i] = place;
    place = psi[i][place];
  }
  return path;
}

/** Sound: To Pitch... 0 75 600 */
export function toPitch(sound: Sound): Pitch {
  return pitchByAutocorrelation(sound, {
    timeStep: 0,
    minimumPitch: 75,
    periodsPerWindow: 3,
    maxCandidates: 15,
    gaussian: false,
    silenceThreshold: 0.03,
    voicingThreshold: 0.45,
    octaveCost: 0.01,
    octaveJumpCost: 0.35,
    voicedUnvoicedCost: 0.14,
    ceiling: 600,
  });
}

/** Sound: To Harmonicity (ac)... 0.01 75 0.1 1.0 (Parselmouth's defaults), in dB. */
export function toHarmonicity(sound: Sound): Curve {
  const pitch = pitchByAutocorrelation(sound, {
    timeStep: 0.01,
    minimumPitch: 75,
    periodsPerWindow: 1,
    maxCandidates: 15,
    gaussian: true,
    silenceThreshold: 0.1,
    voicingThreshold: 0,
    octaveCost: 0,
    octaveJumpCost: 0,
    voicedUnvoicedCost: 0,
    ceiling: 0.5 / sound.dx,
  });
  const z = pitch.frequency.map((f, i) => {
    if (f === 0) return -200;
    const r = pitch.strength[i];
    return r <= 1e-15 ? -150 : r > 1 - 1e-15 ? 150 : 10 * Math.log10(r / (1 - r));
  });
  return { xmin: pitch.xmin, xmax: pitch.xmax, nx: pitch.nx, dx: pitch.dx, x1: pitch.x1, z };
}

// --- formants ---------------------------------------------------------------

export function resample(sound: Sound, sampleRate: number, precision = 50): Sound {
  const upfactor = sampleRate * sound.dx;
  if (Math.abs(upfactor - 1) < 1e-6) return { ...sound, z: sound.z.slice() };
  const nx = Math.floor((sound.xmax - sound.xmin) * sampleRate + 0.5);
  if (nx < 1) throw new RangeError("The resampled sound would have no samples.");

  let source = sound.z;
  if (upfactor < 1) {
    const padding = 1000;
    let nfft = 1;
    while (nfft < sound.nx + 2 * padding) nfft *= 2;
    const data = new Float64Array(nfft);
    data.set(sound.z, padding);
    const fft = new RealFft(nfft);
    fft.forward(data);
    // Praat packs the spectrum as [DC, Nyquist, re1, im1, re2, im2, ...] and
    // zeroes it from 1-based position floor(upfactor * nfft).
    for (let i = Math.floor(upfactor * nfft) - 1; i < nfft; i += 1) {
      if (i < 2) continue;
      if (i % 2 === 0) fft.re[i / 2] = 0;
      else fft.im[(i - 1) / 2] = 0;
    }
    fft.re[nfft / 2] = 0;
    fft.im[nfft / 2] = 0;
    fft.inverse(data);
    source = data.slice(padding, padding + sound.nx);
  }

  const dx = 1 / sampleRate;
  const x1 = 0.5 * (sound.xmin + sound.xmax - (nx - 1) / sampleRate);
  const z = new Float64Array(nx);
  for (let i = 0; i < nx; i += 1) z[i] = interpolateSinc(source, xToIndex(sound, x1 + i * dx), precision);
  return { xmin: sound.xmin, xmax: sound.xmax, nx, dx, x1, z };
}

/** Linear prediction by Burg's method (Anderson 1978). */
function burgCoefficients(x: Float64Array, n: number, order: number): Float64Array {
  const a = new Float64Array(order + 1);
  const previous = new Float64Array(order + 1);
  const b1 = new Float64Array(n + 1);
  const b2 = new Float64Array(n + 1);
  b1[1] = x[0];
  b2[n - 1] = x[n - 1];
  for (let j = 2; j <= n - 1; j += 1) b1[j] = b2[j - 1] = x[j - 1];
  for (let i = 1; i <= order; i += 1) {
    let numerator = 0;
    let denominator = 0;
    for (let j = 1; j <= n - i; j += 1) {
      numerator += b1[j] * b2[j];
      denominator += b1[j] * b1[j] + b2[j] * b2[j];
    }
    if (denominator <= 0) return a;
    a[i] = (2 * numerator) / denominator;
    for (let j = 1; j <= i - 1; j += 1) a[j] = previous[j] - a[i] * previous[i - j];
    if (i < order) {
      for (let j = 1; j <= i; j += 1) previous[j] = a[j];
      for (let j = 1; j <= n - i - 1; j += 1) {
        b1[j] -= previous[i] * b2[j];
        b2[j] = b2[j + 1] - previous[i] * b1[j + 1];
      }
    }
  }
  return a;
}

/**
 * Roots of the monic polynomial z^m - a1 z^(m-1) - ... - am.
 *
 * Praat takes the eigenvalues of the companion matrix (LAPACK) and polishes them
 * with Newton-Raphson. Aberth's simultaneous iteration converges to the same
 * roots without needing an eigenvalue solver.
 */
function linearPredictionRoots(a: Float64Array): { re: Float64Array; im: Float64Array } {
  const m = a.length - 1;
  const re = new Float64Array(m);
  const im = new Float64Array(m);
  for (let k = 0; k < m; k += 1) {
    const angle = (2 * Math.PI * k) / m + 0.4;
    re[k] = 0.9 * Math.cos(angle);
    im[k] = 0.9 * Math.sin(angle);
  }
  for (let iteration = 0; iteration < 200; iteration += 1) {
    let largest = 0;
    for (let k = 0; k < m; k += 1) {
      const x = re[k];
      const y = im[k];
      let pr = 1;
      let pi = 0;
      let dr = 0;
      let di = 0;
      for (let j = 1; j <= m; j += 1) {
        const ndr = dr * x - di * y + pr;
        di = dr * y + di * x + pi;
        dr = ndr;
        const npr = pr * x - pi * y - a[j];
        pi = pr * y + pi * x;
        pr = npr;
      }
      if (pr === 0 && pi === 0) continue;
      let d = dr * dr + di * di;
      if (d === 0) d = 1e-300;
      const nr = (pr * dr + pi * di) / d;
      const ni = (pi * dr - pr * di) / d;
      let sr = 0;
      let si = 0;
      for (let j = 0; j < m; j += 1) {
        if (j === k) continue;
        const ex = x - re[j];
        const ey = y - im[j];
        const e = ex * ex + ey * ey || 1e-300;
        sr += ex / e;
        si -= ey / e;
      }
      const qr = 1 - (nr * sr - ni * si);
      const qi = -(nr * si + ni * sr);
      const q = qr * qr + qi * qi || 1e-300;
      const stepR = (nr * qr + ni * qi) / q;
      const stepI = (ni * qr - nr * qi) / q;
      re[k] = x - stepR;
      im[k] = y - stepI;
      largest = Math.max(largest, Math.abs(stepR) + Math.abs(stepI));
    }
    if (largest < 1e-14) break;
  }
  return { re, im };
}

/** Sound: To Formant (burg)... 0 5 5500 0.025 50 */
export function toFormants(original: Sound): Formants {
  const poles = 10;
  const maximumFrequency = 5500;
  const halfWindowDuration = 0.025;
  const preEmphasisFrequency = 50;
  const safetyMargin = 50;

  const sound = resample(original, maximumFrequency * 2);
  const { z, dx, nx } = sound;
  const nyquist = 0.5 / dx;
  const dt = halfWindowDuration / 4;
  const duration = nx * dx;
  let frameCount = 1 + Math.floor((duration - 2 * halfWindowDuration) / dt);
  let windowSamples = Math.floor((2 * halfWindowDuration) / dx);
  const halfWindow = Math.floor(windowSamples / 2);
  let x1 = sound.x1 + 0.5 * (duration - dx - (frameCount - 1) * dt);
  if (frameCount < 1) {
    frameCount = 1;
    x1 = sound.x1 + 0.5 * duration;
    windowSamples = nx;
  }
  if (windowSamples < poles + 1) throw new RangeError("Window too short.");

  const emphasis = Math.exp(-2 * Math.PI * preEmphasisFrequency * dx);
  for (let i = nx - 1; i >= 1; i -= 1) z[i] -= emphasis * z[i - 1];

  const window = new Float64Array(windowSamples);
  const imid = 0.5 * (windowSamples + 1);
  const edge = Math.exp(-12);
  for (let i = 1; i <= windowSamples; i += 1) {
    window[i - 1] =
      (Math.exp((-48 * (i - imid) * (i - imid)) / (windowSamples + 1) / (windowSamples + 1)) - edge) / (1 - edge);
  }

  const frames: number[][] = [];
  const buffer = new Float64Array(windowSamples);
  for (let iframe = 1; iframe <= frameCount; iframe += 1) {
    const left = lowIndex(sound, x1 + (iframe - 1) * dt);
    const start = Math.max(1, left + 1 - halfWindow);
    const end = Math.min(nx, left + halfWindow);
    const length = Math.min(end - start + 1, windowSamples);
    let silent = true;
    for (let i = 0; i < length; i += 1) {
      const value = z[start - 1 + i];
      if (value !== 0) silent = false;
      buffer[i] = value * window[i];
    }
    const formants: number[] = [];
    if (!silent) {
      const roots = linearPredictionRoots(burgCoefficients(buffer, length, poles));
      for (let k = 0; k < poles; k += 1) {
        if (roots.im[k] < 0) continue;
        const f = (Math.abs(Math.atan2(roots.im[k], roots.re[k])) * nyquist) / Math.PI;
        if (f >= safetyMargin && f <= nyquist - safetyMargin) formants.push(f);
      }
      formants.sort((p, q) => p - q);
    }
    frames.push(formants);
  }
  return { xmin: sound.xmin, xmax: sound.xmax, nx: frameCount, dx: dt, x1, frames };
}

export function formantAtTime(formants: Formants, number: number, time: number): number {
  return valueAtX(formants, time, (i) => formants.frames[i - 1][number - 1] ?? NaN);
}

// --- intensity --------------------------------------------------------------

/** Sound: To Intensity... 100 0 yes, then the energy average in dB. */
export function averageIntensity(sound: Sound): number {
  const windowDuration = 3.2 / 100;
  const { z, dx, nx } = sound;
  const halfSamples = Math.floor(windowDuration / dx);
  const window = new Float64Array(2 * halfSamples + 1);
  for (let i = 0; i < window.length; i += 1) {
    const x = ((i - halfSamples) * dx) / windowDuration;
    window[i] = besselI0((2 * Math.PI * Math.PI + 0.5) * Math.sqrt(Math.max(0, 1 - x * x)));
  }
  const dt = windowDuration / 4;
  const { nx: frames, x1 } = shortTermAnalysis(sound, 2 * windowDuration, dt);
  let energy = 0;
  for (let f = 0; f < frames; f += 1) {
    const centre = nearestIndex(sound, x1 + f * dt);
    const left = Math.max(1, centre - halfSamples);
    const right = Math.min(nx, centre + halfSamples);
    let average = 0;
    for (let i = left; i <= right; i += 1) average += z[i - 1];
    average /= right - left + 1;
    let sum = 0;
    let weight = 0;
    for (let i = left; i <= right; i += 1) {
      const w = window[i - centre + halfSamples];
      sum += (z[i - 1] - average) ** 2 * w;
      weight += w;
    }
    const relative = sum / weight / 4e-10;
    energy += relative < 1e-30 ? 1e-30 : relative;
  }
  return 10 * Math.log10(energy / frames);
}

// --- pulses, jitter, shimmer --------------------------------------------------

const pitchAtTime = (pitch: Pitch, t: number) =>
  valueAtX(pitch, t, (i) => {
    const f = pitch.frequency[i - 1];
    return f > 0 && f < pitch.ceiling ? f : NaN;
  });

function voicedIntervalAfter(pitch: Pitch, after: number): [number, number] | null {
  const voiced = (i: number) => pitch.frequency[i - 1] > 0 && pitch.frequency[i - 1] < pitch.ceiling;
  let left = Math.max(1, highIndex(pitch, after));
  while (left <= pitch.nx && !voiced(left)) left += 1;
  if (left > pitch.nx) return null;
  let right = left;
  while (right <= pitch.nx && voiced(right)) right += 1;
  right -= 1;
  const tleft = indexToX(pitch, left) - 0.5 * pitch.dx;
  const tright = Math.min(indexToX(pitch, right) + 0.5 * pitch.dx, pitch.xmax);
  if (tleft >= pitch.xmax - 0.5 * pitch.dx || tright <= after) return null;
  return [Math.max(tleft, pitch.xmin), tright];
}

/** Time of the largest absolute amplitude, by parabolic interpolation. */
function findExtremum(sound: Sound, tmin: number, tmax: number): number {
  const { z } = sound;
  const first = Math.max(1, lowIndex(sound, tmin));
  const last = Math.min(sound.nx, highIndex(sound, tmax));
  const n = last - first + 1;
  if (n <= 0) return (tmin + tmax) / 2;
  const at = (i: number) => z[first - 2 + i];
  let position: number;
  if (n === 1) {
    position = 1;
  } else if (n === 2) {
    const a = Math.abs(at(1));
    const b = Math.abs(at(2));
    position = a > b ? 1 : a < b ? 2 : 1.5;
  } else {
    let imin = 1;
    let imax = 1;
    for (let i = 2; i <= n; i += 1) {
      if (at(i) < at(imin)) imin = i;
      if (at(i) > at(imax)) imax = i;
    }
    const extreme = Math.abs(at(imin)) > Math.abs(at(imax)) ? imin : imax;
    if (at(imin) === at(imax)) position = 0.5 * (n + 1);
    else if (extreme === 1 || extreme === n) position = extreme;
    else {
      const l = at(extreme - 1);
      const r = at(extreme + 1);
      position = extreme + (0.5 * (r - l)) / (2 * at(extreme) - l - r);
    }
  }
  return sound.x1 + (first - 1 + position - 1) * sound.dx;
}

function findMaximumCorrelation(sound: Sound, t1: number, windowLength: number, tmin2: number, tmax2: number) {
  const { z, nx } = sound;
  const half = 0.5 * windowLength;
  const left1 = nearestIndex(sound, t1 - half);
  const right1 = nearestIndex(sound, t1 + half);
  const left2min = lowIndex(sound, tmin2 - half);
  const left2max = highIndex(sound, tmax2 - half);
  let correlation = -1;
  let before = 0;
  let after = 0;
  let best = 0;
  let peak = 0;
  let r1 = 0;
  let r2 = 0;
  let r3 = 0;
  for (let left2 = left2min; left2 <= left2max; left2 += 1) {
    let norm1 = 0;
    let norm2 = 0;
    let product = 0;
    let localPeak = 0;
    for (let i1 = left1, i2 = left2; i1 <= right1; i1 += 1, i2 += 1) {
      if (i1 < 1 || i1 > nx || i2 < 1 || i2 > nx) continue;
      const a = z[i1 - 1];
      const b = z[i2 - 1];
      norm1 += a * a;
      norm2 += b * b;
      product += a * b;
      if (Math.abs(b) > localPeak) localPeak = Math.abs(b);
    }
    r1 = r2;
    r2 = r3;
    r3 = product !== 0 ? product / Math.sqrt(norm1 * norm2) : 0;
    if (r2 > correlation && r2 >= r1 && r2 >= r3) {
      before = r1;
      correlation = r2;
      after = r3;
      best = left2 - 1;
      peak = localPeak;
    }
  }
  if (correlation <= -1) return { correlation, time: t1, peak: 0 };
  const curvature = 2 * correlation - before - after;
  if (curvature !== 0) {
    const slope = 0.5 * (after - before);
    correlation += (0.5 * slope * slope) / curvature;
    best += slope / curvature;
  }
  return { correlation, time: t1 + (best - left1) * sound.dx, peak };
}

/** Sound & Pitch: To PointProcess (cc) */
export function toPointProcess(sound: Sound, pitch: Pitch): number[] {
  const points: number[] = [];
  const add = (t: number) => {
    let left = points.length;
    while (left > 0 && points[left - 1] > t) left -= 1;
    if (points[left - 1] !== t || left === points.length) points.splice(left, 0, t);
  };
  let globalPeak = 0;
  for (let i = 0; i < sound.nx; i += 1) globalPeak = Math.max(globalPeak, Math.abs(sound.z[i]));

  let t = pitch.xmin;
  let addedRight = -1e308;
  for (;;) {
    const interval = voicedIntervalAfter(pitch, t);
    if (!interval) break;
    const [tleft, tright] = interval;
    const middle = (tleft + tright) / 2;
    const f0middle = pitchAtTime(pitch, middle);
    const start = findExtremum(sound, middle - 0.5 / f0middle, middle + 0.5 / f0middle);
    add(start);

    let time = start;
    for (;;) {
      const f0 = pitchAtTime(pitch, time);
      if (Number.isNaN(f0)) break;
      const found = findMaximumCorrelation(sound, time, 1 / f0, time - 1.25 / f0, time - 0.8 / f0);
      time = found.correlation === -1 ? time - 1 / f0 : found.time;
      const { correlation, peak } = found;
      if (time < tleft) {
        if (correlation > 0.7 && peak > 0.023333 * globalPeak && time - addedRight > 0.8 / f0) add(time);
        break;
      }
      if (correlation > 0.3 && (peak === 0 || peak > 0.01 * globalPeak) && time - addedRight > 0.8 / f0) add(time);
    }
    time = start;
    for (;;) {
      const f0 = pitchAtTime(pitch, time);
      if (Number.isNaN(f0)) break;
      const found = findMaximumCorrelation(sound, time, 1 / f0, time + 0.8 / f0, time + 1.25 / f0);
      time = found.correlation === -1 ? time + 1 / f0 : found.time;
      const { correlation, peak } = found;
      if (time > tright) {
        if (correlation > 0.7 && peak > 0.023333 * globalPeak) {
          add(time);
          addedRight = time;
        }
        break;
      }
      if (correlation > 0.3 && (peak === 0 || peak > 0.01 * globalPeak)) {
        add(time);
        addedRight = time;
      }
    }
    t = tright;
  }
  return points;
}

const MIN_PERIOD = 0.0001;
const MAX_PERIOD = 0.02;
const MAX_PERIOD_FACTOR = 1.3;
const MAX_AMPLITUDE_FACTOR = 1.6;

const factor = (a: number, b: number) => (a > b ? a / b : b / a);
const isPeriodPair = (p1: number, p2: number) =>
  p1 >= MIN_PERIOD && p1 <= MAX_PERIOD && p2 >= MIN_PERIOD && p2 <= MAX_PERIOD && factor(p1, p2) <= MAX_PERIOD_FACTOR;

function meanPeriod(points: number[]): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const interval = points[i + 1] - points[i];
    if (interval <= 0 || interval < MIN_PERIOD || interval > MAX_PERIOD) continue;
    const previous = i > 0 ? points[i] - points[i - 1] : NaN;
    const next = i + 2 < points.length ? points[i + 2] - points[i + 1] : NaN;
    // Rejected only when it differs too much from *both* neighbours.
    if (factor(interval, previous) > MAX_PERIOD_FACTOR && factor(interval, next) > MAX_PERIOD_FACTOR) continue;
    sum += interval;
    count += 1;
  }
  return count > 0 ? sum / count : NaN;
}

/** Get jitter (local)... 0 0 0.0001 0.02 1.3 (a fraction, not a percentage). */
export function jitterLocal(points: number[]): number {
  let periods = points.length - 1;
  if (periods < 2) return NaN;
  let sum = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const p1 = points[i] - points[i - 1];
    const p2 = points[i + 1] - points[i];
    if (isPeriodPair(p1, p2)) sum += Math.abs(p1 - p2);
    else periods -= 1;
  }
  return periods < 2 ? NaN : sum / (periods - 1) / meanPeriod(points);
}

function hannWindowedRms(sound: Sound, tmid: number, widthLeft: number, widthRight: number): number {
  const first = Math.max(1, highIndex(sound, tmid - widthLeft));
  const last = Math.min(sound.nx, lowIndex(sound, tmid + widthRight));
  if (last - first + 1 < 3) return NaN;
  let squares = 0;
  let windowSquares = 0;
  for (let i = first; i <= last; i += 1) {
    const t = indexToX(sound, i);
    const w = 0.5 + 0.5 * Math.cos((Math.PI * (t - tmid)) / (t < tmid ? widthLeft : widthRight));
    squares += (sound.z[i - 1] * w) ** 2;
    windowSquares += w * w;
  }
  return Math.sqrt(squares / windowSquares);
}

/** Get shimmer (local)... 0 0 0.0001 0.02 1.3 1.6 (a fraction, not a percentage). */
export function shimmerLocal(sound: Sound, points: number[]): number {
  if (points.length < 3) return NaN;
  const peaks: { t: number; a: number }[] = [];
  for (let i = 1; i < points.length - 1; i += 1) {
    const p1 = points[i] - points[i - 1];
    const p2 = points[i + 1] - points[i];
    if (!isPeriodPair(p1, p2)) continue;
    const a = hannWindowedRms(sound, points[i], 0.2 * p1, 0.2 * p2);
    if (a > 0) peaks.push({ t: points[i], a });
  }
  let difference = 0;
  let count = 0;
  for (let i = 1; i < peaks.length; i += 1) {
    const p = peaks[i].t - peaks[i - 1].t;
    if (p < MIN_PERIOD || p > MAX_PERIOD || factor(peaks[i - 1].a, peaks[i].a) > MAX_AMPLITUDE_FACTOR) continue;
    difference += Math.abs(peaks[i - 1].a - peaks[i].a);
    count += 1;
  }
  if (count < 1) return NaN;
  // Praat averages over every peak but the last one.
  let total = 0;
  for (let i = 0; i < peaks.length - 1; i += 1) total += peaks[i].a;
  const average = total / (peaks.length - 1);
  return average === 0 ? NaN : difference / count / average;
}
