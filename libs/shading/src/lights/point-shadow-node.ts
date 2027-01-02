import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslCross, tslCubeTexture, tslFloat, tslSelect, tslVec3 } from "@effect-three/tsl/tsl";

import type { ShadowFilterKind } from "#/types.ts";

import type { ShadowMap } from "./shadow-map.ts";
import { averageShadowTaps } from "./shadow-taps.ts";

type FloatNode = ReturnType<typeof tslFloat>;

type Vec3Node = ReturnType<typeof tslVec3>;

const longestAxis = (direction: Vec3Node): FloatNode => {
  const size = direction.abs();
  return tslFloat(size.x.max(size.y).max(size.zz));
};

const depthAlong = (map: ShadowMap, distance: FloatNode): ((axis: FloatNode) => FloatNode) => {
  const range = map.far.sub(map.near);
  const base = map.far.div(range).add(map.bias);
  const slope = map.near.mul(map.far).div(range.mul(distance));
  return (axis) => tslFloat(base.sub(slope.div(axis)));
};

const compareAt = (map: ShadowMap, direction: Vec3Node, reference: FloatNode): FloatNode =>
  tslFloat(tslCubeTexture(map.depthTexture, direction).compare(reference));

const softFilter = (
  map: ShadowMap,
  direction: Vec3Node,
  depthAt: (axis: FloatNode) => FloatNode,
): FloatNode => {
  const texel = map.radius.div(map.mapSize.x);
  const size = direction.abs();
  const helper = tslSelect(
    size.x.greaterThan(size.zz),
    tslVec3(NOTHING, WHOLE, NOTHING),
    tslVec3(WHOLE, NOTHING, NOTHING),
  );
  const tangent = tslVec3(tslCross(direction, helper)).normalize();
  const bitangent = tslVec3(tslCross(direction, tangent));
  return averageShadowTaps((offset) => {
    const shift = tangent.mul(offset.x).add(bitangent.mul(offset.y)).mul(texel);
    const towards = tslVec3(direction.add(shift));
    return compareAt(map, towards, depthAt(longestAxis(towards)));
  });
};

export const pointShadowFilter = (
  map: ShadowMap,
  filter: ShadowFilterKind,
  fromLight: Vec3Node,
): FloatNode => {
  const viewDepth = longestAxis(fromLight);
  const distance = tslFloat(fromLight.length());
  const direction = tslVec3(fromLight.div(distance));
  const depthAt = depthAlong(map, distance);
  const inReach = viewDepth.lessThanEqual(map.far).and(viewDepth.greaterThanEqual(map.near));
  if (filter === "basic") {
    const reference = depthAt(tslFloat(viewDepth.div(distance)));
    return tslFloat(tslSelect(inReach, compareAt(map, direction, reference), WHOLE));
  }
  return tslFloat(tslSelect(inReach, softFilter(map, direction, depthAt), WHOLE));
};
