import { FOUR, HALF, ONE, ZERO } from "@effect-three/numbers";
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

/** @hime5 effect-three.pixel-match.bend-places */
export const PLACES: readonly BendFormula[] = [
  {
    name: "model matrix",
    upstream: () => modelWorldMatrix.mul(vec4(normalLocal, ONE)).xyz,
    port: () => tslModelWorldMatrix().mul(tslVec4(tslNormalLocal(), ONE)).xyz,
  },
  {
    name: "model normal matrix",
    upstream: () => vec3(modelNormalMatrix.mul(normalLocal).mul(HALF)),
    port: () => tslModelNormalMatrix().mul(tslNormalLocal()).mul(HALF),
  },
  {
    name: "inverse model matrix",
    upstream: () => modelWorldMatrixInverse.mul(vec4(positionWorld, ONE)).xyz,
    port: () => tslModelWorldMatrixInverse().mul(tslVec4(tslPositionWorld(), ONE)).xyz,
  },
  {
    name: "model view matrix",
    upstream: () => modelViewMatrix.mul(vec4(positionLocal, ONE)).xyz.div(FOUR),
    port: () => tslModelViewMatrix().mul(tslVec4(tslPositionLocal(), ONE)).xyz.div(FOUR),
  },
  { name: "model position", upstream: () => modelPosition, port: tslModelPosition },
  {
    name: "model scale",
    upstream: () => vec3(modelScale).mul(HALF),
    port: () => tslModelScale().mul(HALF),
  },
  { name: "model direction", upstream: () => modelDirection, port: tslModelDirection },
  {
    name: "model view position",
    upstream: () => vec3(modelViewPosition).div(FOUR),
    port: () => tslModelViewPosition().div(FOUR),
  },
  {
    name: "inverse projection",
    upstream: () =>
      vec3(
        cameraProjectionMatrixInverse.mul(cameraProjectionMatrix).mul(vec4(normalLocal, ONE)).xyz,
      ),
    port: () =>
      tslCameraProjectionMatrixInverse()
        .mul(tslCameraProjectionMatrix())
        .mul(tslVec4(tslNormalLocal(), ONE)).xyz,
  },
  {
    name: "clip space",
    upstream: () => vec3(clipSpace.xy.div(clipSpace.w), ZERO),
    port: () => tslVec3(tslClipSpace().xy.div(tslClipSpace().ww), ZERO),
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
    upstream: () => transpose(modelWorldMatrix).mul(vec4(normalLocal, ZERO)).xyz,
    port: () => tslTranspose(tslModelWorldMatrix()).mul(tslVec4(tslNormalLocal(), ZERO)).xyz,
  },
  {
    name: "small inverse matrix",
    upstream: () => vec3(inverse(modelNormalMatrix).mul(normalLocal)),
    port: () => tslInverse(tslModelNormalMatrix()).mul(tslNormalLocal()),
  },
  {
    name: "small transposed matrix",
    upstream: () => vec3(transpose(modelNormalMatrix).mul(normalLocal).mul(HALF)),
    port: () => tslTranspose(tslModelNormalMatrix()).mul(tslNormalLocal()).mul(HALF),
  },
  {
    name: "determinants",
    upstream: () =>
      vec3(determinant(modelWorldMatrix), determinant(modelNormalMatrix).mul(HALF), ZERO),
    port: () =>
      tslVec3(
        tslDeterminant(tslModelWorldMatrix()),
        tslDeterminant(tslModelNormalMatrix()).mul(HALF),
        ZERO,
      ),
  },
];
