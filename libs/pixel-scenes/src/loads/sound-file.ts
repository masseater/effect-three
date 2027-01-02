import { Array as EffArray } from "effect";

/** @hime5 effect-three.pixel-match.sound-format */
const FORMAT = {
  rate: 8000,
  samples: 400,
  bytesPerSample: 2,
  header: 36,
  chunk: 16,
  bits: 16,
  channels: 1,
  encoding: 1,
  peak: 20_000,
  pitch: 0.2,
} as const;

/** @hime5 effect-three.pixel-match.sound-bytes */
const SOUND_BYTES = FORMAT.samples * FORMAT.bytesPerSample;

const textBytes = (text: string): readonly number[] => [...new TextEncoder().encode(text)];

const longBytes = (amount: number): readonly number[] => [
  ...new Uint8Array(new Uint32Array([amount]).buffer),
];

const shortBytes = (amount: number): readonly number[] => [
  ...new Uint8Array(new Int16Array([amount]).buffer),
];

/** @hime5 effect-three.pixel-match.sound-samples */
const SAMPLES = EffArray.makeBy(FORMAT.samples, (index) =>
  shortBytes(Math.round(FORMAT.peak * Math.sin(index * FORMAT.pitch))),
);

/** @hime5 effect-three.pixel-match.sound-body */
const BODY = new Uint8Array([
  ...textBytes("RIFF"),
  ...longBytes(FORMAT.header + SOUND_BYTES),
  ...textBytes("WAVEfmt "),
  ...longBytes(FORMAT.chunk),
  ...shortBytes(FORMAT.encoding),
  ...shortBytes(FORMAT.channels),
  ...longBytes(FORMAT.rate),
  ...longBytes(FORMAT.rate * FORMAT.bytesPerSample),
  ...shortBytes(FORMAT.bytesPerSample),
  ...shortBytes(FORMAT.bits),
  ...textBytes("data"),
  ...longBytes(SOUND_BYTES),
  ...EffArray.flatten(SAMPLES),
]).toBase64();

/** @hime5 effect-three.pixel-match.sound-file */
export const SOUND_FILE = `data:audio/wav;base64,${BODY}`;
