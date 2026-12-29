import {
  DEG_TO_RAD,
  HALF,
  LCG_MOD,
  LCG_MULT,
  ONE,
  RAD_TO_DEG,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";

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
    return ZERO;
  }
  if (value >= high) {
    return ONE;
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
  return ZERO;
};

export const lerp = (start: number, end: number, alpha: number): number =>
  (ONE - alpha) * start + alpha * end;

export const damp = (
  start: number,
  end: number,
  step: Readonly<{ lambda: number; delta: number }>,
): number => lerp(start, end, ONE - Math.exp(-step.lambda * step.delta));

export const pingpong = (value: number, length = ONE): number =>
  length - Math.abs(euclideanModulo(value, length * TWO) - length);

export const smoothstep = (value: number, low: number, high: number): number => {
  const scaled = normalizedParam(value, low, high);
  return scaled * scaled * (THREE - TWO * scaled);
};

export const smootherstep = (value: number, low: number, high: number): number => {
  const scaled = normalizedParam(value, low, high);
  return scaled * scaled * scaled * (scaled * (scaled * SMOOTH_SIX - SMOOTH_FIFTEEN) + SMOOTH_TEN);
};

export const degToRad = (degrees: number): number => degrees * DEG_TO_RAD;

export const radToDeg = (radians: number): number => radians * RAD_TO_DEG;

export const isPowerOfTwo = (value: number): boolean =>
  value > ZERO && Number.isInteger(Math.log2(value));

export const ceilPowerOfTwo = (value: number): number => TWO ** Math.ceil(Math.log2(value));

export const floorPowerOfTwo = (value: number): number => TWO ** Math.floor(Math.log2(value));

export const createSeededRandom = (initialSeed: number): (() => number) => {
  const positiveSeed = Math.floor(Math.abs(initialSeed)) % LCG_MOD;
  let state = positiveSeed;
  if (state === ZERO) {
    state = ONE;
  }
  return (): number => {
    state = (state * LCG_MULT) % LCG_MOD;
    return (state - ONE) / (LCG_MOD - ONE);
  };
};

export const randFloat = (low: number, high: number, random: () => number): number =>
  low + random() * (high - low);

export const randFloatSpread = (range: number, random: () => number): number =>
  range * (HALF - random());

export const randInt = (low: number, high: number, random: () => number): number =>
  low + Math.floor(random() * (high - low + ONE));
