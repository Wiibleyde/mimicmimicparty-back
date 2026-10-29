export const FEATURES_VERSION = 1;
export const FEATURES_SAMPLE_RATE = 16_000;
export const HOP_MS = 10;

export type SoundFeatures = {
  version: typeof FEATURES_VERSION;
  sampleRate: typeof FEATURES_SAMPLE_RATE;
  hopMs: typeof HOP_MS;
  durationMs: number;
  pitch: (number | null)[];
  onsets: number[];
};

const MIN_FREQUENCY_HZ = 60;
const MAX_FREQUENCY_HZ = 1000;
const YIN_WINDOW_MS = 25;
const YIN_THRESHOLD = 0.1;
const SILENCE_RMS = 0.01;
const ENERGY_WINDOW_MS = 20;
const ONSET_DELTA = 0.1;
const ONSET_MEDIAN_FRAMES = 10;
const MIN_ONSET_GAP_MS = 50;

const samplesPerMs = FEATURES_SAMPLE_RATE / 1000;
const hopSamples = HOP_MS * samplesPerMs;

export function extractFeatures(samples: Float32Array, sampleRate: number): SoundFeatures {
  const signal = resample(samples, sampleRate);
  const frameCount = Math.floor(signal.length / hopSamples);
  return {
    version: FEATURES_VERSION,
    sampleRate: FEATURES_SAMPLE_RATE,
    hopMs: HOP_MS,
    durationMs: Math.round((samples.length / sampleRate) * 1000),
    pitch: pitchContour(signal, frameCount),
    onsets: detectOnsets(signal, frameCount),
  };
}

function resample(samples: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === FEATURES_SAMPLE_RATE) return samples;
  const ratio = sampleRate / FEATURES_SAMPLE_RATE;
  const width = Math.max(1, Math.round(ratio));
  const output = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(start + width, samples.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j] ?? 0;
    output[i] = sum / (end - start);
  }
  return output;
}

function readCentered(signal: Float32Array, center: number, frame: Float32Array) {
  const start = center - Math.floor(frame.length / 2);
  for (let j = 0; j < frame.length; j++) frame[j] = signal[start + j] ?? 0;
}

function rms(frame: Float32Array): number {
  let sum = 0;
  for (const value of frame) sum += value * value;
  return Math.sqrt(sum / frame.length);
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function pitchContour(signal: Float32Array, frameCount: number): (number | null)[] {
  const minLag = Math.floor(FEATURES_SAMPLE_RATE / MAX_FREQUENCY_HZ);
  const maxLag = Math.ceil(FEATURES_SAMPLE_RATE / MIN_FREQUENCY_HZ);
  const window = YIN_WINDOW_MS * samplesPerMs;
  const frame = new Float32Array(window + maxLag + 1);
  const difference = new Float32Array(maxLag + 2);
  const normalized = new Float32Array(maxLag + 2);
  const pitch: (number | null)[] = [];
  for (let i = 0; i < frameCount; i++) {
    readCentered(signal, i * hopSamples, frame);
    if (rms(frame) < SILENCE_RMS) {
      pitch.push(null);
      continue;
    }
    const period = yinPeriod(frame, window, minLag, maxLag, difference, normalized);
    pitch.push(period === null ? null : frequencyToMidi(FEATURES_SAMPLE_RATE / period));
  }
  return pitch;
}

function yinPeriod(
  frame: Float32Array,
  window: number,
  minLag: number,
  maxLag: number,
  difference: Float32Array,
  normalized: Float32Array,
): number | null {
  let cumulative = 0;
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    for (let j = 0; j < window; j++) {
      const delta = (frame[j] ?? 0) - (frame[j + lag] ?? 0);
      sum += delta * delta;
    }
    difference[lag] = sum;
    cumulative += sum;
    normalized[lag] = cumulative === 0 ? 1 : (sum * lag) / cumulative;
  }
  let lag = minLag;
  while (lag <= maxLag && (normalized[lag] ?? 1) >= YIN_THRESHOLD) lag++;
  if (lag > maxLag) return null;
  while (lag < maxLag && (normalized[lag + 1] ?? 1) < (normalized[lag] ?? 1)) lag++;
  return refineLag(difference, lag);
}

function refineLag(difference: Float32Array, lag: number): number {
  const before = difference[lag - 1] ?? 0;
  const at = difference[lag] ?? 0;
  const after = difference[lag + 1] ?? 0;
  const curvature = before - 2 * at + after;
  return curvature <= 0 ? lag : lag + (before - after) / (2 * curvature);
}

function frequencyToMidi(frequency: number): number {
  return Math.round((69 + 12 * Math.log2(frequency / 440)) * 100) / 100;
}

function detectOnsets(signal: Float32Array, frameCount: number): number[] {
  const frame = new Float32Array(ENERGY_WINDOW_MS * samplesPerMs);
  const envelope = Array.from({ length: frameCount }, (_, i) => {
    readCentered(signal, i * hopSamples, frame);
    return rms(frame);
  });
  const peak = envelope.reduce((max, value) => Math.max(max, value), 0);
  if (peak < SILENCE_RMS) return [];
  const flux = envelope.map((value, i) => Math.max(0, value - (envelope[i - 1] ?? 0)) / peak);
  const onsets: number[] = [];
  flux.forEach((value, i) => {
    const neighbours = flux.slice(
      Math.max(0, i - ONSET_MEDIAN_FRAMES),
      i + ONSET_MEDIAN_FRAMES + 1,
    );
    const isPeak = value >= (flux[i - 1] ?? 0) && value > (flux[i + 1] ?? 0);
    const time = i * HOP_MS;
    const last = onsets.at(-1);
    if (!isPeak || value <= median(neighbours) + ONSET_DELTA) return;
    if (last !== undefined && time - last < MIN_ONSET_GAP_MS) return;
    onsets.push(time);
  });
  return onsets;
}
