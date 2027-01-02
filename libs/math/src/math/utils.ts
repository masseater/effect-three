import {
  DEG_TO_RAD,
  NOTHING,
  RAD_TO_DEG,
  SMOOTH_SLOPE,
  SQUARED,
  TWICE,
  WHOLE,
} from "@effect-three/numbers";

/** @hime5 effect-three.math.utils.smooth-six */
const SMOOTH_SIX = 6;

/** @hime5 effect-three.math.utils.smooth-ten */
const SMOOTH_TEN = 10;

/** @hime5 effect-three.math.utils.smooth-fifteen */
const SMOOTH_FIFTEEN = 15;

export const clamp = (value: number, low: number, high: number): number => {
  if (value < low) {
    return low;
  }
  if (value > high) {
    return high;
  }
  return value;
};

const normalizedParam = (value: number, low: number, high: number): number => {
  if (value <= low) {
    return NOTHING;
  }
  if (value >= high) {
    return WHOLE;
  }
  return (value - low) / (high - low);
};

export const euclideanModulo = (value: number, modulus: number): number =>
  ((value % modulus) + modulus) % modulus;

export const mapLinear = (
  value: number,
  inRange: readonly [number, number],
  outRange: readonly [number, number],
): number => {
  const [inLow, inHigh] = inRange;
  const [outLow, outHigh] = outRange;
  return outLow + ((value - inLow) * (outHigh - outLow)) / (inHigh - inLow);
};

export const inverseLerp = (low: number, high: number, value: number): number => {
  if (low !== high) {
    return (value - low) / (high - low);
  }
  return NOTHING;
};

export const lerp = (start: number, end: number, alpha: number): number =>
  (WHOLE - alpha) * start + alpha * end;

export const damp = (
  start: number,
  end: number,
  step: Readonly<{ lambda: number; delta: number }>,
): number => lerp(start, end, WHOLE - Math.exp(-step.lambda * step.delta));

export const pingpong = (value: number, length = WHOLE): number =>
  length - Math.abs(euclideanModulo(value, length * TWICE) - length);

export const smoothstep = (value: number, low: number, high: number): number => {
  const scaled = normalizedParam(value, low, high);
  return scaled * scaled * (SMOOTH_SLOPE - TWICE * scaled);
};

export const smootherstep = (value: number, low: number, high: number): number => {
  const scaled = normalizedParam(value, low, high);
  return scaled * scaled * scaled * (scaled * (scaled * SMOOTH_SIX - SMOOTH_FIFTEEN) + SMOOTH_TEN);
};

export const degToRad = (degrees: number): number => degrees * DEG_TO_RAD;

export const radToDeg = (radians: number): number => radians * RAD_TO_DEG;

export const isPowerOfTwo = (value: number): boolean =>
  value > NOTHING && Number.isInteger(value) && SQUARED ** Math.round(Math.log2(value)) === value;

export const ceilPowerOfTwo = (value: number): number => SQUARED ** Math.ceil(Math.log2(value));

export const floorPowerOfTwo = (value: number): number => SQUARED ** Math.floor(Math.log2(value));
