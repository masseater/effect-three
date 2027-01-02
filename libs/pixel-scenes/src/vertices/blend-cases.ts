import { MIDPOINT } from "@effect-three/numbers";
import { tslPositionLocal, tslSin, tslVarying, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { modelViewProjection, positionLocal, sin, varying } from "three/tsl";
import { ConvertNode, InterpolationSamplingMode, InterpolationSamplingType } from "three/webgpu";
import type { Node } from "three/webgpu";

import { nodeSurface } from "#/node-case.ts";
import type { NodeCase } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

const upstreamPlace = (): Node<"vec3"> => positionLocal.mul(MIDPOINT).add(MIDPOINT);

const portPlace = (): ReturnType<typeof tslVec3> =>
  tslVec3(tslPositionLocal().mul(MIDPOINT).add(MIDPOINT));

const { PERSPECTIVE, FLAT } = InterpolationSamplingType;

/** @hime5 effect-three.pixel-match.blend-cases.ripples */
const RIPPLES = 60;

/** @hime5 effect-three.pixel-match.blend-cases.depth */
const DEPTH = new ConvertNode<"vec4">(modelViewProjection, "vec4").w;

/** @hime5 effect-three.pixel-match.blend-cases.recipes */
const RECIPES: readonly NodeCase[] = [
  {
    name: "a value that stays flat on each triangle",
    upstream: varying(upstreamPlace()).setInterpolation(FLAT),
    port: tslVarying(portPlace()).setInterpolation("flat"),
  },
  {
    name: "a value blended inside the covered part",
    upstream: varying(upstreamPlace()).setInterpolation(
      PERSPECTIVE,
      InterpolationSamplingMode.CENTROID,
    ),
    port: tslVarying(portPlace()).setInterpolation("perspective", "centroid"),
  },
  {
    name: "a value blended straight across the screen",
    upstream: sin(varying(upstreamPlace().mul(DEPTH)).div(varying(DEPTH)).mul(RIPPLES)).abs(),
    port: tslSin(tslVarying(portPlace()).setInterpolation("linear").mul(RIPPLES)).abs(),
  },
];

/** @hime5 effect-three.pixel-match.blend-cases.interpolations */
export const BLEND_CASES: readonly SurfaceCase[] = EffArray.map((recipe: NodeCase) =>
  nodeSurface(recipe),
)(RECIPES);
