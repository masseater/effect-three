import { MIDPOINT } from "@effect-three/numbers";

import type { Quat } from "./contract.ts";
import { quat } from "./rotation.ts";

/** @hime5 effect-three.math.proper-euler.layouts */
const LAYOUTS = {
  XYX: { around: "x", near: "y", far: "zz", flip: 1 },
  YZY: { around: "y", near: "zz", far: "x", flip: 1 },
  ZXZ: { around: "zz", near: "x", far: "y", flip: 1 },
  XZX: { around: "x", near: "zz", far: "y", flip: -1 },
  YXY: { around: "y", near: "x", far: "zz", flip: -1 },
  ZYZ: { around: "zz", near: "y", far: "x", flip: -1 },
} as const;

export const quatFromProperEuler = (
  angles: readonly [number, number, number],
  order: keyof typeof LAYOUTS,
): Quat => {
  const [first, middle, last] = angles;
  const { around, near, far, flip } = LAYOUTS[order];
  const tilt = Math.sin(middle * MIDPOINT);
  const upright = Math.cos(middle * MIDPOINT);
  const sum = (first + last) * MIDPOINT;
  const difference = (first - last) * MIDPOINT;
  return {
    ...quat(),
    [around]: upright * Math.sin(sum),
    [near]: tilt * Math.cos(difference),
    [far]: tilt * Math.sin(difference) * flip,
    ww: upright * Math.cos(sum),
  };
};
