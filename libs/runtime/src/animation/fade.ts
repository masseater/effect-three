import { sampleLinear } from "@effect-three/math/math";
import { NOTHING, X_OFFSET, Y_OFFSET } from "@effect-three/numbers";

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
  values: [Math.fround(values[X_OFFSET]), Math.fround(values[Y_OFFSET])],
});

export const sampleRamp = (ramp: ControlRamp, time: number): number => {
  const [value = NOTHING] = sampleLinear({ ...ramp, stride: 1 }, time);
  return Math.fround(value);
};

export const isRampOver = (ramp: ControlRamp, time: number): boolean => time > ramp.times[Y_OFFSET];
