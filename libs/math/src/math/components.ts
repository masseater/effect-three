import { FLIPPED } from "@effect-three/numbers";

/** @hime5 effect-three.math.components.limits */
const LIMITS = {
  Int8Array: 127,
  Uint8Array: 255,
  Uint8ClampedArray: 255,
  Int16Array: 32_767,
  Uint16Array: 65_535,
  Int32Array: 2_147_483_647,
  Uint32Array: 4_294_967_295,
} as const;

/** @hime5 effect-three.math.components.format */
type ComponentFormat = keyof typeof LIMITS | "Float16Array" | "Float32Array" | "Float64Array";

const isWholeFormat = (format: ComponentFormat): format is keyof typeof LIMITS => format in LIMITS;

export const normalizeComponent = (value: number, format: ComponentFormat): number => {
  if (isWholeFormat(format)) {
    return Math.round(value * LIMITS[format]);
  }
  return value;
};

export const denormalizeComponent = (value: number, format: ComponentFormat): number => {
  if (isWholeFormat(format)) {
    return Math.max(value / LIMITS[format], FLIPPED);
  }
  return value;
};
