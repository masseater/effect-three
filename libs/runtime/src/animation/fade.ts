import { ONE, ZERO } from "@effect-three/core/numbers";
import { sampleLinear } from "@effect-three/math/math";

/** @hime5 effect-three.runtime.fade.ramp */
export interface ControlRamp {
  readonly times: readonly [number, number];
  readonly values: readonly [number, number];
}

export const controlRamp = (
  now: number,
  duration: number,
  values: readonly [number, number],
): ControlRamp => ({
  times: [Math.fround(now), Math.fround(now + duration)],
  values: [Math.fround(values[ZERO]), Math.fround(values[ONE])],
});

export const sampleRamp = (ramp: ControlRamp, time: number): number => {
  const [value = ZERO] = sampleLinear({ ...ramp, stride: ONE }, time);
  return Math.fround(value);
};

export const isRampOver = (ramp: ControlRamp, time: number): boolean => time > ramp.times[ONE];
