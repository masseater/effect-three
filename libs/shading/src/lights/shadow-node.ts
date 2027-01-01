import { FIVE, ONE, TWO_PI, ZERO } from "@effect-three/core/numbers";
import {
  tslBool,
  tslFloat,
  tslInterleavedGradientNoise,
  tslMix,
  tslNormalWorld,
  tslPositionWorld,
  tslScreenCoordinate,
  tslSelect,
  tslTexture,
  tslVec2,
  tslVec3,
  tslVec4,
  tslVogelDiskSample,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Predicate } from "effect";

import type { ShadowFilterKind } from "#/types.ts";

import type { ShadowMap } from "./shadow-map.ts";

type FloatNode = ReturnType<typeof tslFloat>;
type Vec2Node = ReturnType<typeof tslVec2>;
type Vec3Node = ReturnType<typeof tslVec3>;

/** @hime5 effect-three.lights.shadow-node.filter-context */
export interface ShadowFilterContext {
  readonly shadowCoord: Vec3Node;
  readonly depthTexture: ShadowMap["depthTexture"];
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

/** @hime5 effect-three.lights.shadow-node.taps */
const PCF_TAPS = 5;

const defaultCoord = (map: ShadowMap, position: ReturnType<typeof tslVec4>): Vec3Node => {
  const projected = tslVec3(position.xyz.div(position.ww));
  return tslVec3(projected.x, projected.y.oneMinus(), projected.zz.add(map.bias));
};

const compareAt = (map: ShadowMap, uv: Vec2Node, reference: FloatNode): FloatNode =>
  tslFloat(tslTexture(map.depthTexture, uv).compare(reference));

const pcfFilter = (map: ShadowMap, coord: Vec3Node): FloatNode => {
  const reach = map.radius.mul(tslVec2(ONE, ONE).div(map.mapSize));
  const phi = tslInterleavedGradientNoise(tslScreenCoordinate().xy).mul(TWO_PI);
  const taps = EffArray.makeBy(PCF_TAPS, (tap) => {
    const offset = tslVogelDiskSample(tap, PCF_TAPS, phi).mul(reach);
    return compareAt(map, tslVec2(coord.xy.add(offset)), tslFloat(coord.zz));
  });
  const sum = EffArray.reduce(taps, tslFloat(ZERO), (acc, tap) => tslFloat(acc.add(tap)));
  return tslFloat(sum.div(FIVE));
};

const sampleFilter = (source: ShadowSource, coord: Vec3Node): FloatNode => {
  if (source.filter === "basic") {
    return compareAt(source.shadowMap, tslVec2(coord.xy), tslFloat(coord.zz));
  }
  return pcfFilter(source.shadowMap, coord);
};

const insideFrustum = (coord: Vec3Node): ReturnType<typeof tslBool> => {
  const inX = coord.x.greaterThanEqual(ZERO).and(coord.x.lessThanEqual(ONE));
  const inY = coord.y.greaterThanEqual(ZERO).and(coord.y.lessThanEqual(ONE));
  return tslBool(inX.and(inY).and(coord.zz.lessThanEqual(ONE)));
};

const filtered = (source: ShadowSource, coord: Vec3Node): FloatNode => {
  if (Predicate.isNotUndefined(source.setupShadowFilter)) {
    const { depthTexture } = source.shadowMap;
    return source.setupShadowFilter({ shadowCoord: coord, depthTexture });
  }
  return tslFloat(tslSelect(insideFrustum(coord), sampleFilter(source, coord), ONE));
};

const shadowCoordOf = (source: ShadowSource, position: ReturnType<typeof tslVec4>): Vec3Node => {
  if (Predicate.isNotUndefined(source.setupShadowCoord)) {
    return source.setupShadowCoord(position);
  }
  return defaultCoord(source.shadowMap, position);
};

const buildShadowNode = (source: ShadowSource): FloatNode => {
  const map = source.shadowMap;
  const received = tslPositionWorld().add(tslNormalWorld().mul(map.normalBias));
  const position = tslVec4(map.matrix.mul(tslVec4(received, ONE)));
  const lit = filtered(source, shadowCoordOf(source, position));
  return tslFloat(tslMix(ONE, lit, map.intensity));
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
