import {
  CUBE_FACES,
  MIDPOINT,
  NOTHING,
  SMOOTH_SLOPE,
  STEP,
  TWICE,
  WHOLE,
} from "@effect-three/numbers";
import { tslFloat, tslMix, tslSelect, tslVec2, tslVec3 } from "@effect-three/tsl/tsl";

import type { Direction, EnvMap } from "./pmrem-filters.ts";

type Place = ReturnType<typeof tslVec2>;

type Scalar = ReturnType<typeof tslFloat>;

/** @hime5 effect-three.renderer.cubic-cube.face */
interface CubeFace {
  readonly axis: Scalar;
  readonly side: Scalar;
  readonly place: Place;
}

const longestAxis = (
  direction: Direction,
): Pick<CubeFace, "axis"> & Readonly<{ on: Direction }> => {
  const reach = tslVec3(direction.abs()).toVar();
  const isAcross = reach.x.greaterThan(reach.zz).and(reach.x.greaterThan(reach.y));
  const upright = tslSelect(reach.zz.greaterThan(reach.y), tslFloat(TWICE), tslFloat(WHOLE));
  return {
    axis: tslFloat(tslSelect(isAcross, tslFloat(NOTHING), upright)).toVar(),
    on: tslVec3(direction.div(reach.x.max(reach.y).max(reach.zz))).toVar(),
  };
};

const faceOf = (direction: Direction): CubeFace => {
  const { axis, on } = longestAxis(direction.toVar());
  const isX = axis.equal(NOTHING);
  const isY = axis.equal(STEP);
  const side = tslSelect(isX, on.x, tslSelect(isY, on.y, on.zz));
  const beside = tslSelect(isY, tslVec2(on.zz, on.x), on.xy);
  const flat = tslVec2(tslSelect(isX, tslVec2(on.y, on.zz), beside));
  return {
    axis,
    side: tslFloat(side).toVar(),
    place: tslVec2(flat.mul(MIDPOINT).add(MIDPOINT)).toVar(),
  };
};

const towardsPlace = ({ axis, side }: CubeFace, place: Place): Direction => {
  const flat = tslVec2(place.mul(TWICE).sub(WHOLE)).toVar();
  const beside = tslSelect(axis.equal(STEP), tslVec3(flat.y, side, flat.x), tslVec3(flat, side));
  return tslVec3(tslSelect(axis.equal(NOTHING), tslVec3(side, flat), beside));
};

/** @hime5 effect-three.renderer.cubic-cube.folded */
interface FoldedWeights {
  readonly before: Place;
  readonly after: Place;
  readonly share: Place;
}

const cubed = (value: Place): Place => tslVec2(value.mul(value).mul(value));

const riseShare = (part: Place): Place => {
  const slope = part.mul(-TWICE).add(SMOOTH_SLOPE);
  const rise = part.mul(part.mul(slope).add(SMOOTH_SLOPE)).add(WHOLE);
  return tslVec2(rise.div(CUBE_FACES)).toVar();
};

const foldWeights = (place: Place, size: number): FoldedWeights => {
  const texel = tslVec2(place.mul(size).sub(MIDPOINT)).toVar();
  const corner = tslVec2(texel.floor()).toVar();
  const part = tslVec2(texel.sub(corner)).toVar();
  const share = riseShare(part);
  const pulled = cubed(tslVec2(part.oneMinus())).div(share.oneMinus().mul(CUBE_FACES));
  const pushed = cubed(part).div(share.mul(CUBE_FACES));
  const before = corner.add(MIDPOINT).sub(pulled).div(size);
  const after = corner
    .add(WHOLE + MIDPOINT)
    .add(pushed)
    .div(size);
  return { before: tslVec2(before).toVar(), after: tslVec2(after).toVar(), share };
};

export const cubicCube = (envMap: EnvMap, direction: Direction, size: number): Direction => {
  const face = faceOf(direction);
  const { before, after, share } = foldWeights(face.place, size);
  const tap = (place: Place): Direction =>
    tslVec3(envMap.sample(towardsPlace(face, place)).level(NOTHING).rgb);
  const upper = tslMix(tap(before), tap(tslVec2(after.x, before.y)), share.x);
  const lower = tslMix(tap(tslVec2(before.x, after.y)), tap(after), share.x);
  return tslVec3(tslMix(upper, lower, share.y));
};
