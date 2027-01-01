import { BYTE_MAX, ONE, ZERO } from "@effect-three/core/numbers";
import { tslFloat, tslFloor, tslFract, tslSelect, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";

import type { MaterialDescriptor } from "#/types.ts";

import { local } from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

/** @hime5 effect-three.renderer.shading-depth.byte-steps */
const BYTE_STEPS = { one: 256, two: 65_536, three: 16_777_216 } as const;

/** @hime5 effect-three.renderer.shading-depth.upscale */
const UPSCALE = BYTE_STEPS.one / BYTE_MAX;

/** @hime5 effect-three.renderer.shading-depth.split */
interface DepthSplit {
  readonly rest: SurfaceNode;
  readonly fraction: SurfaceNode;
}

const splitAt = (value: SurfaceNode): DepthSplit => {
  const scaled = local(value);
  return { rest: local(tslFloor(scaled)), fraction: local(tslFract(scaled)) };
};

const guardEnds = (depth: SurfaceNode, packed: SurfaceNode, filled: SurfaceNode): SurfaceNode => {
  const inside = tslSelect(depth.greaterThanEqual(ONE), filled, packed);
  return tslSelect(depth.lessThanEqual(ZERO), filled.mul(ZERO), inside);
};

const packRg = (depth: SurfaceNode): SurfaceNode => {
  const low = splitAt(depth.mul(BYTE_STEPS.one));
  const packed = tslVec4(low.rest.div(BYTE_MAX), low.fraction, ZERO, ONE);
  return guardEnds(depth, packed, tslVec4(ONE, ONE, ZERO, ONE));
};

const packRgb = (depth: SurfaceNode): SurfaceNode => {
  const low = splitAt(depth.mul(BYTE_STEPS.two));
  const middle = splitAt(low.rest.div(BYTE_STEPS.one));
  const green = middle.fraction.mul(UPSCALE);
  const packed = tslVec4(middle.rest.div(BYTE_MAX), green, low.fraction, ONE);
  return guardEnds(depth, packed, tslVec4(ONE));
};

const packRgba = (depth: SurfaceNode): SurfaceNode => {
  const last = splitAt(depth.mul(BYTE_STEPS.three));
  const low = splitAt(last.rest.div(BYTE_STEPS.one));
  const middle = splitAt(low.rest.div(BYTE_STEPS.one));
  const green = middle.fraction.mul(UPSCALE);
  const blue = low.fraction.mul(UPSCALE);
  const packed = tslVec4(middle.rest.div(BYTE_MAX), green, blue, last.fraction);
  return guardEnds(depth, packed, tslVec4(ONE));
};

const showDepth = (depth: SurfaceNode): SurfaceNode =>
  tslVec4(tslVec3(tslFloat(depth).oneMinus()), ONE);

/** @hime5 effect-three.renderer.shading-depth.packings */
const PACKINGS: Readonly<
  Record<MaterialDescriptor["depthPacking"], (depth: SurfaceNode) => SurfaceNode>
> = { basic: showDepth, rg: packRg, rgb: packRgb, rgba: packRgba };

export const packDepth = (
  packing: MaterialDescriptor["depthPacking"],
  depth: SurfaceNode,
): SurfaceNode => local(PACKINGS[packing](local(depth)));
