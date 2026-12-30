import { HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { Number as EffNumber, Option } from "effect";

import type { MaterialDescriptor, MaterialInput } from "#/types.ts";

import { flattenTslUniformValue, sampleHeadless2D } from "./backend-shared.ts";
import type { HeadlessSampleableTex } from "./backend-shared.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import type { TslAstParam } from "./material-tsl-hooks.ts";

/** @hime5 effect-three.renderer.headless-tsl.tex-ops */
const TEXTURE_OPS = new Set<string>([
  "texture",
  "texture-level",
  "texture-grad",
  "texture-array",
  "texture-cube",
  "texture-load",
  "texture-size",
  "texture-compare",
  "texture-gather",
]);

/** @hime5 effect-three.renderer.headless-tsl.default-cam */
const DEFAULT_QUAD_CAM = { near: 0.1, far: 1000, minDenom: 0.0001 } as const;

/** @hime5 effect-three.renderer.headless-tsl.quad-res */
export interface QuadEvalResources {
  readonly uniforms: Readonly<Record<string, readonly number[]>>;
  readonly textures: ReadonlyMap<string, HeadlessSampleableTex>;
  readonly texCache: WeakMap<object, boolean>;
}

const hasChildTexSimple = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "binary") {
    return has(ast.left) || has(ast.right);
  }
  if (ast.op === "unary") {
    return has(ast.arg);
  }
  return false;
};

const hasChildTexTernary = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "ternary") {
    return has(ast.first) || has(ast.second) || has(ast.third);
  }
  if (ast.op === "select") {
    return has(ast.cond) || has(ast.whenTrue) || has(ast.whenFalse);
  }
  return false;
};

const anyHas = (nodes: readonly TslAstParam[], has: (node: TslAstParam) => boolean): boolean => {
  for (const node of nodes) {
    if (has(node)) {
      return true;
    }
  }
  return false;
};

const hasChildTexList = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "construct") {
    return anyHas(ast.parts, has);
  }
  if (ast.op === "call") {
    return anyHas(ast.args, has);
  }
  if (ast.op === "storage") {
    return has(ast.index);
  }
  return false;
};

const hasChildTexData = (ast: TslAstParam, has: (node: TslAstParam) => boolean): boolean => {
  if (ast.op === "swizzle") {
    return has(ast.target);
  }
  if (ast.op === "cast") {
    return has(ast.value);
  }
  if (ast.op === "index") {
    return has(ast.target) || has(ast.index);
  }
  return hasChildTexList(ast, has);
};

const computeHasTexture = (ast: TslAstParam, cache: WeakMap<object, boolean>): boolean => {
  const visit = (child: TslAstParam): boolean =>
    cache.getOrInsertComputed(child, () => computeHasTexture(child, cache));
  return (
    TEXTURE_OPS.has(ast.op) ||
    hasChildTexSimple(ast, visit) ||
    hasChildTexTernary(ast, visit) ||
    hasChildTexData(ast, visit)
  );
};

export const hasTextureSubtree = (ast: TslAstParam, cache: WeakMap<object, boolean>): boolean =>
  cache.getOrInsertComputed(ast, () => computeHasTexture(ast, cache));

const linearizeViewportDepth = (
  textures: ReadonlyMap<string, HeadlessSampleableTex>,
  uVal: number,
  vVal: number,
): number => {
  const depthTex = textures.get("tsl_viewport_depth_texture");
  const rawDepth = sampleHeadless2D(depthTex, { uVal, vVal, layer: ZERO })[ZERO];
  const denom = Math.max(
    DEFAULT_QUAD_CAM.far - rawDepth * (DEFAULT_QUAD_CAM.far - DEFAULT_QUAD_CAM.near),
    DEFAULT_QUAD_CAM.minDenom,
  );
  return EffNumber.clamp((DEFAULT_QUAD_CAM.near * rawDepth) / denom, {
    minimum: ZERO,
    maximum: ONE,
  });
};

export const buildQuadPixelBuiltins = (
  res: QuadEvalResources,
  coords: Readonly<{
    px: number;
    py: number;
    uVal: number;
    vVal: number;
    vpW: number;
    vpH: number;
  }>,
): Readonly<Record<string, readonly number[]>> => ({
  ...res.uniforms,
  uv: [coords.uVal, coords.vVal],
  screenUV: [coords.uVal, coords.vVal],
  screenCoordinate: [coords.px + HALF, coords.py + HALF, ZERO, ONE],
  screenSize: [coords.vpW, coords.vpH],
  positionWorld: [coords.uVal * TWO - ONE, coords.vVal * TWO - ONE, ZERO],
  normalWorld: [ZERO, ZERO, ONE],
  cameraPosition: [ZERO, ZERO, ZERO],
  cameraNear: [DEFAULT_QUAD_CAM.near],
  cameraFar: [DEFAULT_QUAD_CAM.far],
  cameraViewMatrix: mat4Identity(),
  cameraProjectionMatrix: mat4Identity(),
  cameraWorldMatrix: mat4Identity(),
  lightPosition: [ZERO, ZERO, ZERO],
  lightShadowMatrix: mat4Identity(),
  shadowFactor: [ONE],
  viewportLinearDepth: [linearizeViewportDepth(res.textures, coords.uVal, coords.vVal)],
});

const collectQuadUniformsAndTex = (
  compiled: ReturnType<typeof compileMaterialShaders>,
  resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>,
): QuadEvalResources => {
  const uniforms: Record<string, readonly number[]> = {};
  for (const entry of compiled.userUniforms) {
    uniforms[entry.name] = flattenTslUniformValue(entry.readValue());
  }
  const textures = new Map<string, HeadlessSampleableTex>();
  for (const entry of compiled.userTextures) {
    const resolved = resolveTexture(entry.getTexture());
    if (Option.isSome(resolved)) {
      textures.set(entry.name, resolved.value);
    }
  }
  return { uniforms, textures, texCache: new WeakMap<object, boolean>() };
};

export const prepareQuadResources = (
  materialInput: MaterialInput,
  material: MaterialDescriptor,
  spec: Readonly<{
    frameId: number;
    resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
  }>,
): QuadEvalResources => {
  const compiled = compileMaterialShaders({ material: materialInput, fullscreenQuad: true });
  for (const upd of compiled.onObjectUpdates) {
    upd({ object: materialInput, frameId: spec.frameId });
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ object: materialInput, frameId: spec.frameId });
  }
  return collectQuadUniformsAndTex(compiled, spec.resolveTexture);
};
