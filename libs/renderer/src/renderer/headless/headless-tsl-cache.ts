import { mat4Identity } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, STEP, TWICE, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import { flattenTslUniformValue, sampleHeadless2D } from "#/renderer/frame-state/index.ts";
import type { HeadlessSampleableTex } from "#/renderer/frame-state/index.ts";
import type { TslAstParam } from "#/renderer/material-hooks/index.ts";
import { compileMaterialShaders } from "#/renderer/material-program/index.ts";
import type { MaterialDescriptor, MaterialInput } from "#/types.ts";

export { compileMaterialShaders } from "#/renderer/material-program/index.ts";

/** @hime5 effect-three.renderer.headless-tsl.tex-ops */
const TEXTURE_OPS = new Set<string>([
  "texture",
  "texture-level",
  "texture-grad",
  "texture-array",
  "texture-volume",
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
  readonly exposure: number;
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
  spec: Readonly<{ uVal: number; vVal: number; near: number; far: number }>,
): number => {
  const depthTex = textures.get("tsl_viewport_depth_texture");
  const rawDepth = sampleHeadless2D(depthTex, {
    uVal: spec.uVal,
    vVal: spec.vVal,
    layer: 0,
  })[X_OFFSET];
  const denom = Math.max(spec.far - rawDepth * (spec.far - spec.near), DEFAULT_QUAD_CAM.minDenom);
  return EffNumber.clamp((spec.near * rawDepth) / denom, {
    minimum: 0,
    maximum: 1,
  });
};

/** @hime5 effect-three.renderer.headless-tsl.frag-overrides */
export interface HeadlessFragBuiltinOverrides {
  readonly worldPos?: readonly [number, number, number];
  readonly normal?: readonly [number, number, number];
  readonly uv?: readonly [number, number];
  readonly cameraPos?: readonly [number, number, number];
  readonly cameraNear?: number;
  readonly cameraFar?: number;
  readonly cameraViewMatrix?: readonly number[];
  readonly cameraProjectionMatrix?: readonly number[];
  readonly cameraWorldMatrix?: readonly number[];
}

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
  overrides: HeadlessFragBuiltinOverrides = {},
): Readonly<Record<string, readonly number[]>> => {
  const near = overrides.cameraNear ?? DEFAULT_QUAD_CAM.near;
  const far = overrides.cameraFar ?? DEFAULT_QUAD_CAM.far;
  return {
    ...res.uniforms,
    uv: overrides.uv ?? [coords.uVal, coords.vVal],
    screenUV: [coords.uVal, coords.vVal],
    screenCoordinate: [coords.px + MIDPOINT, coords.py + MIDPOINT, NOTHING, WHOLE],
    screenSize: [coords.vpW, coords.vpH],
    positionWorld: overrides.worldPos ?? [
      coords.uVal * TWICE - STEP,
      coords.vVal * TWICE - STEP,
      NOTHING,
    ],
    normalWorld: overrides.normal ?? [NOTHING, NOTHING, WHOLE],
    cameraPosition: overrides.cameraPos ?? [NOTHING, NOTHING, NOTHING],
    cameraNear: [near],
    cameraFar: [far],
    cameraViewMatrix: overrides.cameraViewMatrix ?? mat4Identity(),
    cameraProjectionMatrix: overrides.cameraProjectionMatrix ?? mat4Identity(),
    cameraWorldMatrix: overrides.cameraWorldMatrix ?? mat4Identity(),
    toneMappingExposure: [res.exposure],
    lightPosition: [NOTHING, NOTHING, NOTHING],
    lightTargetPosition: [NOTHING, NOTHING, NOTHING],
    lightShadowMatrix: mat4Identity(),
    viewportLinearDepth: [
      linearizeViewportDepth(res.textures, { uVal: coords.uVal, vVal: coords.vVal, near, far }),
    ],
  };
};

export const collectQuadUniformsAndTex = (
  compiled: ReturnType<typeof compileMaterialShaders>,
  spec: Readonly<{
    exposure: number;
    resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
  }>,
): QuadEvalResources => {
  const uniforms: Record<string, readonly number[]> = {};
  for (const entry of compiled.userUniforms) {
    uniforms[entry.name] = flattenTslUniformValue(entry.readValue());
  }
  const textures = new Map<string, HeadlessSampleableTex>();
  for (const entry of compiled.userTextures) {
    const resolved = spec.resolveTexture(entry.getTexture());
    if (Option.isSome(resolved)) {
      textures.set(entry.name, resolved.value);
    }
  }
  return {
    uniforms,
    textures,
    exposure: spec.exposure,
    texCache: new WeakMap<object, boolean>(),
  };
};

export const prepareQuadResources = (
  materialInput: MaterialInput,
  material: MaterialDescriptor,
  spec: Readonly<{
    frameId: number;
    exposure: number;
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
  return collectQuadUniformsAndTex(compiled, spec);
};
