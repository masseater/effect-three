import { NOTHING, W_OFFSET, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Predicate, pipe } from "effect";

import type { ClipCut, ClipPlanes, Vec3 } from "#/renderer/contract.ts";

const isPointKept =
  ({ x, y, zz }: Vec3) =>
  ({ value }: ClipCut): boolean =>
    x * value[X_OFFSET] + y * value[Y_OFFSET] + zz * value[Z_OFFSET] + value[W_OFFSET] >= NOTHING;

export const isUncut = (clipping: ClipPlanes | undefined, point: Vec3): boolean => {
  if (Predicate.isUndefined(clipping)) {
    return true;
  }
  const { unions, intersections } = clipping;
  const isBeyond = isPointKept(point);
  return (
    pipe(unions, EffArray.every(isBeyond)) &&
    (EffArray.isReadonlyArrayEmpty(intersections) || pipe(intersections, EffArray.some(isBeyond)))
  );
};
