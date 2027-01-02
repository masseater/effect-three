import { NOTHING } from "@effect-three/numbers";
import {
  tslBitangentGeometry,
  tslBitangentLocal,
  tslBitangentView,
  tslBitangentViewFrame,
  tslBitangentWorld,
  tslNormalFlat,
  tslParallaxDirection,
  tslParallaxUV,
  tslTangentGeometry,
  tslTangentLocal,
  tslTangentView,
  tslTangentViewFrame,
  tslTangentWorld,
  tslTbnViewMatrix,
  tslUv,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";
import {
  TBNViewMatrix,
  bitangentGeometry,
  bitangentLocal,
  bitangentView,
  bitangentViewFrame,
  bitangentWorld,
  normalFlat,
  parallaxDirection,
  parallaxUV,
  tangentGeometry,
  tangentLocal,
  tangentView,
  tangentViewFrame,
  tangentWorld,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { OperatorNode } from "three/webgpu";

import type { BendFormula } from "./bend-formula.ts";

/** @hime5 effect-three.pixel-match.bend-frames.sample-table */
const SAMPLE = { half: 0.5 } as const;

/** @hime5 effect-three.pixel-match.bend-tangents */
export const TANGENTS: readonly BendFormula[] = [
  {
    name: "tangent attribute",
    upstream: () => vec3(tangentGeometry.xy, tangentGeometry.w),
    port: (): ReturnType<typeof tslVec3> => {
      const tangent = tslTangentGeometry();
      return tslVec3(tangent.xy, tangent.ww);
    },
  },
  { name: "local tangent", upstream: () => tangentLocal, port: tslTangentLocal },
  { name: "world tangent", upstream: () => tangentWorld, port: tslTangentWorld },
  {
    name: "raw bitangent",
    upstream: () => bitangentGeometry,
    port: tslBitangentGeometry,
  },
  { name: "local bitangent", upstream: () => bitangentLocal, port: tslBitangentLocal },
  { name: "world bitangent", upstream: () => bitangentWorld, port: tslBitangentWorld },
];

/** @hime5 effect-three.pixel-match.bend-frames */
export const FRAMES: readonly BendFormula[] = [
  { name: "view tangent", upstream: () => tangentView, port: tslTangentView },
  { name: "view bitangent", upstream: () => bitangentView, port: tslBitangentView },
  { name: "derived tangent", upstream: () => tangentViewFrame, port: tslTangentViewFrame },
  {
    name: "derived bitangent",
    upstream: () => bitangentViewFrame,
    port: tslBitangentViewFrame,
  },
  {
    name: "tangent space turn",
    upstream: () => new OperatorNode("*", TBNViewMatrix, vec3(SAMPLE.half, NOTHING, SAMPLE.half)),
    port: () => tslTbnViewMatrix().mul(tslVec3(SAMPLE.half, NOTHING, SAMPLE.half)),
  },
  { name: "parallax", upstream: () => parallaxDirection, port: tslParallaxDirection },
  {
    name: "parallax uv",
    upstream: () => parallaxUV(uv(), vec2(SAMPLE.half)),
    port: () => tslParallaxUV(tslUv(), tslVec2(SAMPLE.half)),
  },
  { name: "facet normal", upstream: () => normalFlat, port: tslNormalFlat },
];
