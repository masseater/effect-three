import {
  BOX_CORNERS,
  HALF_FLOAT_BIAS,
  NOTHING,
  SQUARED,
  STEP,
  TWICE,
  WHOLE,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Result } from "effect";
import { decode } from "effect/encoding/Base64";

/** @hime5 effect-three.textures.half-float.layout */
const HALF_FLOAT = {
  byteSpan: 256,
  signSpan: 32_768,
  exponentSpan: 1024,
  exponentMask: 32,
  subnormalScale: 5.960464477539063e-8,
  largest: 65_504,
  singleBias: 112,
  singleMantissa: 8_388_608,
} as const;

export const decodeHalfWords = (base64: string): Uint16Array => {
  const bytes = decode(base64).pipe(Result.getOrElse(() => new Uint8Array()));
  const words = new Uint16Array(bytes.length / TWICE);
  for (let idx = 0; idx < words.length; idx += STEP) {
    words[idx] =
      (bytes[idx * TWICE] ?? NOTHING) +
      (bytes[idx * TWICE + Y_OFFSET] ?? NOTHING) * HALF_FLOAT.byteSpan;
  }
  return words;
};

const signOf = (word: number): number => {
  if (word >= HALF_FLOAT.signSpan) {
    return -WHOLE;
  }
  return WHOLE;
};

export const fromHalfFloat = (word: number): number => {
  const magnitude = word % HALF_FLOAT.signSpan;
  const exponent = Math.floor(magnitude / HALF_FLOAT.exponentSpan) % HALF_FLOAT.exponentMask;
  const mantissa = magnitude % HALF_FLOAT.exponentSpan;
  if (exponent === NOTHING) {
    return signOf(word) * mantissa * HALF_FLOAT.subnormalScale;
  }
  return (
    signOf(word) *
    (STEP + mantissa / HALF_FLOAT.exponentSpan) *
    SQUARED ** (exponent - HALF_FLOAT_BIAS)
  );
};

/** @hime5 effect-three.textures.half-float.bits */
const BITS = new DataView(new ArrayBuffer(BOX_CORNERS));

const halfMagnitude = (magnitude: number): number => {
  BITS.setFloat32(NOTHING, magnitude);
  const bits = BITS.getUint32(NOTHING);
  const exponent = Math.floor(bits / HALF_FLOAT.singleMantissa) - HALF_FLOAT.singleBias;
  if (exponent <= NOTHING) {
    return Math.floor(BITS.getFloat32(NOTHING) / HALF_FLOAT.subnormalScale);
  }
  const mantissa = bits % HALF_FLOAT.singleMantissa;
  const scale = HALF_FLOAT.singleMantissa / HALF_FLOAT.exponentSpan;
  return exponent * HALF_FLOAT.exponentSpan + Math.floor(mantissa / scale);
};

export const toHalfFloat = (value: number): number => {
  const bounds = { minimum: 0, maximum: HALF_FLOAT.largest };
  const magnitude = halfMagnitude(EffNumber.clamp(Math.abs(value), bounds));
  if (value < NOTHING || Object.is(value, -NOTHING)) {
    return HALF_FLOAT.signSpan + magnitude;
  }
  return magnitude;
};
