import { extractFeatures, FEATURES_SAMPLE_RATE } from "../../game/scoring/features";

declare const self: Worker;

self.onmessage = ({ data }: MessageEvent<Float32Array>) => {
  self.postMessage(extractFeatures(data, FEATURES_SAMPLE_RATE));
};
