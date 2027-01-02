import { createQuat, createVec3 } from "@effect-three/math/math";
import type { createMat4 } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";

type World = ReturnType<typeof createMat4>;

type Point = ReturnType<typeof createVec3>;

/** @hime5 effect-three.runtime.audio.place */
interface Place {
  readonly position: Point;
  readonly ahead: Point;
  readonly above: Point;
}

/** @hime5 effect-three.runtime.audio.axis-params */
export type AxisParams = readonly [AudioParam, AudioParam, AudioParam];

export const placeIn = (world: World, facing: number): Place => {
  const position = createVec3();
  const turn = createQuat();
  world.decompose(position, turn, createVec3());
  return {
    position,
    ahead: createVec3(NOTHING, NOTHING, facing).applyQuaternion(turn),
    above: createVec3(NOTHING, WHOLE, NOTHING).applyQuaternion(turn),
  };
};

export const slideTo = (
  params: AxisParams,
  point: Point,
  endTime: number,
): readonly AudioParam[] => {
  const [across, upward, deep] = params;
  return [
    across.linearRampToValueAtTime(point.x, endTime),
    upward.linearRampToValueAtTime(point.y, endTime),
    deep.linearRampToValueAtTime(point.zz, endTime),
  ];
};

export const slides = (spatial: object): boolean => "positionX" in spatial;

/** @hime5 effect-three.runtime.audio.instant-place */
interface InstantPlace {
  readonly setPosition: (x: number, y: number, zz: number) => void;
  readonly setOrientation: (
    ...axes: readonly [number, number, number, number, number, number]
  ) => void;
}

export const placeAtOnce = (spatial: InstantPlace, { position, ahead, above }: Place): Place => {
  spatial.setPosition(position.x, position.y, position.zz);
  spatial.setOrientation(ahead.x, ahead.y, ahead.zz, above.x, above.y, above.zz);
  return { position, ahead, above };
};
