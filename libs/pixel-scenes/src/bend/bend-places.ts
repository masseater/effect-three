import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslCameraProjectionMatrix,
  tslCameraProjectionMatrixInverse,
  tslClipSpace,
  tslDeterminant,
  tslInverse,
  tslModelDirection,
  tslModelNormalMatrix,
  tslModelPosition,
  tslModelScale,
  tslModelViewMatrix,
  tslModelViewPosition,
  tslModelWorldMatrix,
  tslModelWorldMatrixInverse,
  tslNormalLocal,
  tslPositionLocal,
  tslPositionWorld,
  tslPositionWorldDirection,
  tslTransformNormal,
  tslTransformNormalToView,
  tslTranspose,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import {
  cameraProjectionMatrix,
  cameraProjectionMatrixInverse,
  clipSpace,
  determinant,
  inverse,
  modelDirection,
  modelNormalMatrix,
  modelPosition,
  modelScale,
  modelViewMatrix,
  modelViewPosition,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  normalLocal,
  positionLocal,
  positionWorld,
  positionWorldDirection,
  transformNormal,
  transformNormalToView,
  transpose,
  vec3,
  vec4,
} from "three/tsl";

import type { BendFormula } from "./bend-formula.ts";

/** @hime5 effect-three.pixel-match.bend-places.sample-table */
const SAMPLE = { half: 0.5, n4: 4 } as const;

/** @hime5 effect-three.pixel-match.bend-places */
export const PLACES: readonly BendFormula[] = [
  {
    name: "model matrix",
    upstream: () => modelWorldMatrix.mul(vec4(normalLocal, WHOLE)).xyz,
    port: () => tslModelWorldMatrix().mul(tslVec4(tslNormalLocal(), WHOLE)).xyz,
  },
  {
    name: "model normal matrix",
    upstream: () => vec3(modelNormalMatrix.mul(normalLocal).mul(SAMPLE.half)),
    port: () => tslModelNormalMatrix().mul(tslNormalLocal()).mul(SAMPLE.half),
  },
  {
    name: "inverse model matrix",
    upstream: () => modelWorldMatrixInverse.mul(vec4(positionWorld, WHOLE)).xyz,
    port: () => tslModelWorldMatrixInverse().mul(tslVec4(tslPositionWorld(), WHOLE)).xyz,
  },
  {
    name: "model view matrix",
    upstream: () => modelViewMatrix.mul(vec4(positionLocal, WHOLE)).xyz.div(SAMPLE.n4),
    port: () => tslModelViewMatrix().mul(tslVec4(tslPositionLocal(), WHOLE)).xyz.div(SAMPLE.n4),
  },
  { name: "model position", upstream: () => modelPosition, port: tslModelPosition },
  {
    name: "model scale",
    upstream: () => vec3(modelScale).mul(SAMPLE.half),
    port: () => tslModelScale().mul(SAMPLE.half),
  },
  { name: "model direction", upstream: () => modelDirection, port: tslModelDirection },
  {
    name: "model view position",
    upstream: () => vec3(modelViewPosition).div(SAMPLE.n4),
    port: () => tslModelViewPosition().div(SAMPLE.n4),
  },
  {
    name: "inverse projection",
    upstream: () =>
      vec3(
        cameraProjectionMatrixInverse.mul(cameraProjectionMatrix).mul(vec4(normalLocal, WHOLE)).xyz,
      ),
    port: () =>
      tslCameraProjectionMatrixInverse()
        .mul(tslCameraProjectionMatrix())
        .mul(tslVec4(tslNormalLocal(), WHOLE)).xyz,
  },
  {
    name: "clip space",
    upstream: () => vec3(clipSpace.xy.div(clipSpace.w), NOTHING),
    port: () => tslVec3(tslClipSpace().xy.div(tslClipSpace().ww), NOTHING),
  },
  {
    name: "world direction",
    upstream: () => positionWorldDirection,
    port: tslPositionWorldDirection,
  },
  {
    name: "turned normal",
    upstream: () => vec3(transformNormal(normalLocal)),
    port: () => tslTransformNormal(tslNormalLocal()),
  },
  {
    name: "normal to view",
    upstream: () => vec3(transformNormalToView(normalLocal)),
    port: () => tslTransformNormalToView(tslNormalLocal()),
  },
];

/** @hime5 effect-three.pixel-match.bend-matrices */
export const MATRICES: readonly BendFormula[] = [
  {
    name: "transposed matrix",
    upstream: () => transpose(modelWorldMatrix).mul(vec4(normalLocal, NOTHING)).xyz,
    port: () => tslTranspose(tslModelWorldMatrix()).mul(tslVec4(tslNormalLocal(), NOTHING)).xyz,
  },
  {
    name: "small inverse matrix",
    upstream: () => vec3(inverse(modelNormalMatrix).mul(normalLocal)),
    port: () => tslInverse(tslModelNormalMatrix()).mul(tslNormalLocal()),
  },
  {
    name: "small transposed matrix",
    upstream: () => vec3(transpose(modelNormalMatrix).mul(normalLocal).mul(SAMPLE.half)),
    port: () => tslTranspose(tslModelNormalMatrix()).mul(tslNormalLocal()).mul(SAMPLE.half),
  },
  {
    name: "determinants",
    upstream: () =>
      vec3(determinant(modelWorldMatrix), determinant(modelNormalMatrix).mul(SAMPLE.half), NOTHING),
    port: () =>
      tslVec3(
        tslDeterminant(tslModelWorldMatrix()),
        tslDeterminant(tslModelNormalMatrix()).mul(SAMPLE.half),
        NOTHING,
      ),
  },
];
