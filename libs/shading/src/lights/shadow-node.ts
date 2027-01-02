import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslBool,
  tslFloat,
  tslMix,
  tslNormalWorld,
  tslPositionWorld,
  tslSelect,
  tslTexture,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Predicate } from "effect";

import type { ShadowFilterKind } from "#/types.ts";

import { pointShadowFilter } from "./point-shadow-node.ts";
import type { ShadowMap } from "./shadow-map.ts";
import { averageShadowTaps } from "./shadow-taps.ts";

type FloatNode = ReturnType<typeof tslFloat>;

type Vec2Node = ReturnType<typeof tslVec2>;

type Vec3Node = ReturnType<typeof tslVec3>;

/** @hime5 effect-three.lights.shadow-node.filter-context */
export interface ShadowFilterContext {
  readonly shadowCoord: Vec3Node;
  readonly depthTexture: ShadowMap["depthTexture"] | ShadowMap["moments"];
}

/** @hime5 effect-three.lights.shadow-node.coord-hook */
export type ShadowCoordHook = (shadowPosition: ReturnType<typeof tslVec4>) => Vec3Node;

/** @hime5 effect-three.lights.shadow-node.filter-hook */
export type ShadowFilterHook = (context: ShadowFilterContext) => FloatNode;

/** @hime5 effect-three.lights.shadow-node.source */
export interface ShadowSource {
  readonly shadowMap: ShadowMap;
  readonly filter: ShadowFilterKind;
  readonly setupShadowCoord?: ShadowCoordHook | undefined;
  readonly setupShadowFilter?: ShadowFilterHook | undefined;
}

const defaultCoord = (map: ShadowMap, position: ReturnType<typeof tslVec4>): Vec3Node => {
  const projected = tslVec3(position.xyz.div(position.ww));
  return tslVec3(projected.x, projected.y.oneMinus(), projected.zz.add(map.bias));
};

const compareAt = (map: ShadowMap, uv: Vec2Node, reference: FloatNode): FloatNode =>
  tslFloat(tslTexture(map.depthTexture, uv).compare(reference));

const pcfFilter = (map: ShadowMap, coord: Vec3Node): FloatNode => {
  const reach = map.radius.mul(tslVec2(WHOLE, WHOLE).div(map.mapSize));
  return averageShadowTaps((offset) => {
    const uv = tslVec2(coord.xy.add(offset.mul(reach)));
    return compareAt(map, uv, tslFloat(coord.zz));
  });
};

/** @hime5 effect-three.lights.shadow-node.variance */
const VARIANCE = { least: 0.0000001, bleed: 0.3, range: 0.65 } as const;

const vsmFilter = (map: ShadowMap, coord: Vec3Node): FloatNode => {
  const moments = tslTexture(map.moments, tslVec2(coord.xy)).level(NOTHING);
  const variance = moments.y.mul(moments.y).max(VARIANCE.least);
  const behind = coord.zz.sub(moments.x);
  const reached = variance.div(variance.add(behind.mul(behind)));
  const softened = reached.sub(VARIANCE.bleed).div(VARIANCE.range).clamp(NOTHING, WHOLE);
  return tslFloat(tslSelect(coord.zz.lessThanEqual(moments.x), WHOLE, softened));
};

const sampleFilter = (source: ShadowSource, coord: Vec3Node): FloatNode => {
  if (source.filter === "basic") {
    return compareAt(source.shadowMap, tslVec2(coord.xy), tslFloat(coord.zz));
  }
  if (source.filter === "vsm") {
    return vsmFilter(source.shadowMap, coord);
  }
  return pcfFilter(source.shadowMap, coord);
};

const sampledMap = ({ shadowMap, filter }: ShadowSource): ShadowFilterContext["depthTexture"] => {
  if (filter === "vsm") {
    return shadowMap.moments;
  }
  return shadowMap.depthTexture;
};

const insideFrustum = (coord: Vec3Node): ReturnType<typeof tslBool> => {
  const inX = coord.x.greaterThanEqual(NOTHING).and(coord.x.lessThanEqual(WHOLE));
  const inY = coord.y.greaterThanEqual(NOTHING).and(coord.y.lessThanEqual(WHOLE));
  return tslBool(inX.and(inY).and(coord.zz.lessThanEqual(WHOLE)));
};

const filtered = (source: ShadowSource, coord: Vec3Node): FloatNode => {
  if (Predicate.isNotUndefined(source.setupShadowFilter)) {
    return source.setupShadowFilter({ shadowCoord: coord, depthTexture: sampledMap(source) });
  }
  return tslFloat(tslSelect(insideFrustum(coord), sampleFilter(source, coord), WHOLE));
};

const shadowCoordOf = (source: ShadowSource, position: ReturnType<typeof tslVec4>): Vec3Node => {
  if (Predicate.isNotUndefined(source.setupShadowCoord)) {
    return source.setupShadowCoord(position);
  }
  return defaultCoord(source.shadowMap, position);
};

const litFraction = (source: ShadowSource, position: ReturnType<typeof tslVec4>): FloatNode => {
  if (source.shadowMap.shape === "cube") {
    return pointShadowFilter(source.shadowMap, source.filter, tslVec3(position.xyz));
  }
  return filtered(source, shadowCoordOf(source, position));
};

const buildShadowNode = (source: ShadowSource): FloatNode => {
  const map = source.shadowMap;
  const received = tslPositionWorld().add(tslNormalWorld().mul(map.normalBias));
  const position = tslVec4(map.matrix.mul(tslVec4(received, WHOLE)));
  const lit = litFraction(source, position);
  return tslFloat(tslMix(WHOLE, lit, map.intensity));
};

/** @hime5 effect-three.lights.shadow-node.cached */
interface CachedShadowNode {
  readonly source: Omit<ShadowSource, "shadowMap">;
  readonly node: FloatNode;
}

/** @hime5 effect-three.lights.shadow-node.nodes */
const NODES = new WeakMap<ShadowMap, CachedShadowNode>();

const isSameRecipe = (left: CachedShadowNode["source"], right: ShadowSource): boolean =>
  left.filter === right.filter &&
  left.setupShadowCoord === right.setupShadowCoord &&
  left.setupShadowFilter === right.setupShadowFilter;

export const tslShadow = (source: ShadowSource): FloatNode => {
  const cached = NODES.get(source.shadowMap);
  if (Predicate.isNotUndefined(cached) && isSameRecipe(cached.source, source)) {
    return cached.node;
  }
  const { filter, setupShadowCoord, setupShadowFilter } = source;
  const node = buildShadowNode(source);
  NODES.set(source.shadowMap, { source: { filter, setupShadowCoord, setupShadowFilter }, node });
  return node;
};
