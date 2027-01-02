import { Number as EffNumber } from "effect";

import type { Sound } from "./sound.ts";

/** @hime5 effect-three.runtime.audio.fft-size */
const FFT_SIZE = 2048;

/** @hime5 effect-three.runtime.audio.analyser */
interface AudioAnalyser {
  readonly analyser: AnalyserNode;
  readonly getFrequencyData: () => Uint8Array;
  readonly getAverageFrequency: () => number;
}

export const createAudioAnalyser = (
  sound: Pick<Sound, "context" | "getOutput">,
  fftSize = FFT_SIZE,
): AudioAnalyser => {
  const analyser = sound.context.createAnalyser();
  analyser.fftSize = fftSize;
  const data = new Uint8Array(analyser.frequencyBinCount);
  sound.getOutput().connect(analyser);
  const getFrequencyData = (): Uint8Array => {
    analyser.getByteFrequencyData(data);
    return data;
  };
  return {
    analyser,
    getFrequencyData,
    getAverageFrequency: () => EffNumber.sumAll(getFrequencyData()) / data.length,
  };
};
