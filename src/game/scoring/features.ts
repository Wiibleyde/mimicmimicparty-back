export const FEATURES_VERSION = 1;
export const FEATURES_SAMPLE_RATE = 16_000;
export const HOP_MS = 10;

export type SoundFeatures = {
  version: typeof FEATURES_VERSION;
  sampleRate: typeof FEATURES_SAMPLE_RATE;
  hopMs: number;
  durationMs: number;
  pitch: (number | null)[];
  onsets: number[];
};

const MIN_INPUT_SAMPLE_RATE = 8_000;
const MAX_INPUT_SAMPLE_RATE = 192_000;
const MIN_FREQUENCY_HZ = 60;
const MAX_FREQUENCY_HZ = 2000;
const YIN_WINDOW_MS = 25;
export const DEFAULT_YIN_THRESHOLD = 0.1;
const MIN_SILENCE_RMS = 0.001;
const SILENCE_RATIO = 0.03;
const ENERGY_WINDOW_MS = 20;
const ONSET_LAG_FRAMES = 3;
const ONSET_DELTA_DB = 6;
const ONSET_MEDIAN_FRAMES = 10;
export const MIN_ONSET_GAP_MS = 50;

const samplesPerMs = FEATURES_SAMPLE_RATE / 1000;
const hopSamples = HOP_MS * samplesPerMs;

export type FeatureOptions = { yinThreshold?: number };

export function extractFeatures(
  samples: Float32Array,
  sampleRate: number,
  { yinThreshold = DEFAULT_YIN_THRESHOLD }: FeatureOptions = {},
): SoundFeatures {
  if (
    !Number.isFinite(sampleRate) ||
    sampleRate < MIN_INPUT_SAMPLE_RATE ||
    sampleRate > MAX_INPUT_SAMPLE_RATE
  ) {
    throw new RangeError(`Unsupported sample rate: ${sampleRate}`);
  }
  if (!(yinThreshold > 0 && yinThreshold < 1)) {
    throw new RangeError(`yinThreshold must be between 0 and 1: ${yinThreshold}`);
  }
  const signal = resample(samples, sampleRate);
  const frameCount = Math.floor(signal.length / hopSamples);
  const envelope = energyEnvelope(signal, frameCount);
  const loudest = envelope.reduce((max, value) => Math.max(max, value), 0);
  const silence = Math.max(MIN_SILENCE_RMS, loudest * SILENCE_RATIO);
  return {
    version: FEATURES_VERSION,
    sampleRate: FEATURES_SAMPLE_RATE,
    hopMs: HOP_MS,
    durationMs: Math.round((samples.length / sampleRate) * 1000),
    pitch: pitchContour(signal, frameCount, silence, yinThreshold),
    onsets: detectOnsets(envelope, silence),
  };
}

function resample(samples: Float32Array, sampleRate: number): Float32Array {
  const ratio = sampleRate / FEATURES_SAMPLE_RATE;
  const output = new Float32Array(Math.floor(samples.length / ratio));
  if (ratio < 1) {
    for (let i = 0; i < output.length; i++) {
      const position = i * ratio;
      const index = Math.floor(position);
      const current = finite(samples[index]);
      const next = index + 1 < samples.length ? finite(samples[index + 1]) : current;
      output[i] = current + (next - current) * (position - index);
    }
    return output;
  }
  const width = Math.round(ratio);
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(start + width, samples.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += finite(samples[j]);
    output[i] = sum / (end - start);
  }
  return output;
}

const finite = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) ? value : 0;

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

function energyEnvelope(signal: Float32Array, frameCount: number): number[] {
  const frame = new Float32Array(ENERGY_WINDOW_MS * samplesPerMs);
  return Array.from({ length: frameCount }, (_, i) => {
    readCentered(signal, i * hopSamples, frame);
    return rms(frame);
  });
}

function pitchContour(
  signal: Float32Array,
  frameCount: number,
  silence: number,
  yinThreshold: number,
) {
  const minLag = Math.floor(FEATURES_SAMPLE_RATE / MAX_FREQUENCY_HZ);
  const maxLag = Math.ceil(FEATURES_SAMPLE_RATE / MIN_FREQUENCY_HZ);
  const window = YIN_WINDOW_MS * samplesPerMs;
  const frame = new Float32Array(window + maxLag + 1);
  const difference = new Float32Array(maxLag + 2);
  const normalized = new Float32Array(maxLag + 2);
  const pitch: (number | null)[] = [];
  for (let i = 0; i < frameCount; i++) {
    readCentered(signal, i * hopSamples, frame);
    if (rms(frame) < silence) {
      pitch.push(null);
      continue;
    }
    const period = yinPeriod(frame, window, minLag, maxLag, difference, normalized, yinThreshold);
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
  yinThreshold: number,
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
  while (lag <= maxLag && (normalized[lag] ?? 1) >= yinThreshold) lag++;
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

function detectOnsets(envelope: number[], silence: number): number[] {
  const floorDb = 20 * Math.log10(silence);
  const level = envelope.map((value) => 20 * Math.log10(Math.max(value, silence)));
  const rise = level.map((value, i) => value - (level[i - 1] ?? floorDb));
  const flux = level.map((value, i) =>
    Math.max(0, value - (level[i - ONSET_LAG_FRAMES] ?? floorDb)),
  );
  const onsets: number[] = [];
  flux.forEach((value, i) => {
    const neighbours = flux.slice(
      Math.max(0, i - ONSET_MEDIAN_FRAMES),
      i + ONSET_MEDIAN_FRAMES + 1,
    );
    const isPeak = value >= (flux[i - 1] ?? 0) && value > (flux[i + 1] ?? 0);
    if (!isPeak || value <= median(neighbours) + ONSET_DELTA_DB) return;
    const time = steepestRise(rise, i) * HOP_MS;
    const last = onsets.at(-1);
    if (last !== undefined && time - last < MIN_ONSET_GAP_MS) return;
    onsets.push(time);
  });
  return onsets;
}

function steepestRise(rise: number[], peak: number): number {
  let best = peak;
  for (let i = Math.max(0, peak - ONSET_LAG_FRAMES + 1); i <= peak; i++) {
    if ((rise[i] ?? 0) > (rise[best] ?? 0)) best = i;
  }
  return best;
}
