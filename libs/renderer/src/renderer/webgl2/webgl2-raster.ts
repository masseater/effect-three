import { NO_ITEMS, STEP } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { DrawPrimitiveTopology } from "#/renderer/contract.ts";
import { resolveAttachmentBlend, resolveMaterialBlend } from "#/renderer/material-blend.ts";
import type { MaterialBlend } from "#/renderer/material-blend.ts";
import { clipDistanceCount } from "#/renderer/material-program/index.ts";
import { isMirrored } from "#/renderer/scene-collect/index.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import {
  resolveGlBlendEquation,
  resolveGlBlendFactor,
  resolveGlDepthFunc,
} from "#/renderer/targets/index.ts";
import type { MaterialDescriptor, MrtAttachmentSpec, StencilOpMode } from "#/types.ts";

import type { GlDrawBuffersIndexedExt } from "./webgl2-acquire.ts";

/** @hime5 effect-three.renderer.webgl2-raster.stencil-all */
const STENCIL_ALL = 255;

const applySideState = (
  gl: WebGL2RenderingContext,
  side: MaterialDescriptor["side"],
  topology: DrawPrimitiveTopology,
): void => {
  if (topology !== "triangle-list" || side === "double") {
    gl.disable(gl.CULL_FACE);
    return;
  }
  gl.enable(gl.CULL_FACE);
  if (side === "back") {
    gl.cullFace(gl.FRONT);
    return;
  }
  gl.cullFace(gl.BACK);
};

const glBlendArgs = (
  gl: WebGL2RenderingContext,
  { color, alpha }: MaterialBlend,
): Readonly<{
  equations: readonly [number, number];
  factors: readonly [number, number, number, number];
}> => {
  const [src, dst, equation = "add"] = color;
  const [srcAlpha, dstAlpha, equationAlpha = "add"] = alpha;
  return {
    equations: [resolveGlBlendEquation(gl, equation), resolveGlBlendEquation(gl, equationAlpha)],
    factors: [
      resolveGlBlendFactor(gl, src),
      resolveGlBlendFactor(gl, dst),
      resolveGlBlendFactor(gl, srcAlpha),
      resolveGlBlendFactor(gl, dstAlpha),
    ],
  };
};

const applyDepthAndOffsetState = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): void => {
  if (material.depthTest) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(resolveGlDepthFunc(gl, material.depthFunc));
  } else {
    gl.disable(gl.DEPTH_TEST);
  }
  gl.depthMask(material.depthWrite);
  if (material.polygonOffset) {
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(material.polygonOffsetFactor, material.polygonOffsetUnits);
  } else {
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
};

const glStencilOp = (gl: WebGL2RenderingContext, mode: StencilOpMode): number => {
  const table: Readonly<Record<StencilOpMode, number>> = {
    keep: gl.KEEP,
    zero: gl.ZERO,
    replace: gl.REPLACE,
    invert: gl.INVERT,
    "increment-clamp": gl.INCR,
    "decrement-clamp": gl.DECR,
    "increment-wrap": gl.INCR_WRAP,
    "decrement-wrap": gl.DECR_WRAP,
  };
  return table[mode];
};

const applyStencilRule = (gl: WebGL2RenderingContext, material: MaterialDescriptor): void => {
  gl.stencilMask(material.stencilWriteMask);
  const compare = resolveGlDepthFunc(gl, material.stencilFunc);
  gl.stencilFunc(compare, material.stencilRef, material.stencilFuncMask);
  gl.stencilOp(
    glStencilOp(gl, material.stencilFail),
    glStencilOp(gl, material.stencilZFail),
    glStencilOp(gl, material.stencilZPass),
  );
};

const applyWriteState = (gl: WebGL2RenderingContext, material: MaterialDescriptor): void => {
  const { colorWrite } = material;
  gl.colorMask(colorWrite, colorWrite, colorWrite, colorWrite);
  if (material.stencilWrite) {
    gl.enable(gl.STENCIL_TEST);
    applyStencilRule(gl, material);
    return;
  }
  gl.disable(gl.STENCIL_TEST);
};

export const openGlWrites = (gl: WebGL2RenderingContext): void => {
  gl.colorMask(true, true, true, true);
  gl.depthMask(true);
  gl.stencilMask(STENCIL_ALL);
};

const applyBlendState = (gl: WebGL2RenderingContext, material: MaterialDescriptor): void => {
  const blend = resolveMaterialBlend(material);
  if (Option.isNone(blend)) {
    gl.disable(gl.BLEND);
    return;
  }
  gl.enable(gl.BLEND);
  const { equations, factors } = glBlendArgs(gl, blend.value);
  const { red, green, blue } = material.blendColor;
  gl.blendColor(red, green, blue, material.blendAlpha);
  gl.blendEquationSeparate(...equations);
  gl.blendFuncSeparate(...factors);
};

/** @hime5 effect-three.renderer.webgl2-raster.first-clip-distance */
const FIRST_CLIP_DISTANCE = 12_288;

export const openClipDistances = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): void => {
  for (let index = 0; index < clipDistanceCount(material); index += STEP) {
    gl.enable(FIRST_CLIP_DISTANCE + index);
  }
};

export const closeClipDistances = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): void => {
  for (let index = 0; index < clipDistanceCount(material); index += STEP) {
    gl.disable(FIRST_CLIP_DISTANCE + index);
  }
};

const applyCoverageState = (
  gl: WebGL2RenderingContext,
  { alphaToCoverage }: MaterialDescriptor,
): void => {
  if (alphaToCoverage) {
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    return;
  }
  gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
};

export const applyMaterialGlState = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
  topology: DrawPrimitiveTopology = "triangle-list",
): void => {
  applyDepthAndOffsetState(gl, material);
  applyWriteState(gl, material);
  applyCoverageState(gl, material);
  applySideState(gl, material.side, topology);
  applyBlendState(gl, material);
};

const applyWinding = (gl: WebGL2RenderingContext, item: SceneDrawItem): void => {
  if (isMirrored(item)) {
    gl.frontFace(gl.CW);
    return;
  }
  gl.frontFace(gl.CCW);
};

export const applyDrawGlState = (
  gl: WebGL2RenderingContext,
  item: SceneDrawItem,
  material = item.material,
): void => {
  applyWinding(gl, item);
  applyMaterialGlState(gl, material, item.topology);
};

const applySingleIndexedBlend = (
  gl: WebGL2RenderingContext,
  ext: GlDrawBuffersIndexedExt,
  spec: Readonly<{ idx: number; att: MrtAttachmentSpec; material: MaterialDescriptor }>,
): void => {
  const blend = resolveAttachmentBlend(spec.att, spec.material);
  if (Option.isNone(blend)) {
    ext.disableiOES(gl.BLEND, spec.idx);
    return;
  }
  ext.enableiOES(gl.BLEND, spec.idx);
  const { equations, factors } = glBlendArgs(gl, blend.value);
  ext.blendEquationSeparateiOES(spec.idx, ...equations);
  ext.blendFuncSeparateiOES(spec.idx, ...factors);
};

export const applyMrtAttachmentBlendModes = (
  gl: WebGL2RenderingContext,
  extOpt: Option.Option<GlDrawBuffersIndexedExt>,
  spec: Readonly<{ material: MaterialDescriptor; attachments: readonly MrtAttachmentSpec[] }>,
): void => {
  if (Option.isNone(extOpt) || spec.attachments.length === NO_ITEMS) {
    return;
  }
  for (let idx = 0; idx < spec.attachments.length; idx += STEP) {
    const att = spec.attachments[idx];
    if (Predicate.isNotUndefined(att)) {
      applySingleIndexedBlend(gl, extOpt.value, { idx, att, material: spec.material });
    }
  }
};
