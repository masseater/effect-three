import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type {
  MaterialDescriptor,
  MaterialInput,
  MrtAttachmentSpec,
  RenderTargetHandle,
} from "#/types.ts";

import { currentTimestampMs, normalizeMaterialInput } from "./backend-shared.ts";
import type { RendererRuntimeState } from "./backend-shared.ts";
import type { PixelReadRegion } from "./scene-types.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions, GlTimerQueryExt } from "./webgl2-acquire.ts";
import { readGlPixelsOptionalRegion, runGlPostChain } from "./webgl2-fbo.ts";
import type { GlPostTargets, collectEnabledPasses } from "./webgl2-fbo.ts";
import type { GlMaterialProgramEntry, WebGl2ResourceTracker } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyGlViewportRect,
  applyMaterialGlState,
  applyMrtAttachmentBlendModes,
  bindGlResolutionUniform,
  bindGlUserTextures,
  bindGlUserUniforms,
  resolveGlRtReadFormat,
} from "./webgl2-state.ts";

export { collectEnabledPasses, readGlPixelsOptionalRegion } from "./webgl2-fbo.ts";

/** @hime5 effect-three.renderer.webgl2-quad.nanos-per-ms */
const NANOS_PER_MS = 1_000_000;

/** @hime5 effect-three.renderer.webgl2-quad.pending-timer */
export interface PendingGlTimerQuery {
  readonly query: WebGLQuery;
  readonly passIndex: number;
}

/** @hime5 effect-three.renderer.webgl2-quad.timer-host */
export interface GlTimerHost {
  readonly gl: WebGL2RenderingContext;
  readonly state: RendererRuntimeState;
  readonly timerQuery: Option.Option<GlTimerQueryExt>;
  readonly pushTimer: (item: PendingGlTimerQuery) => void;
  readonly drainTimers: () => readonly PendingGlTimerQuery[];
}

/** @hime5 effect-three.renderer.webgl2-quad.ctx */
export interface GlPassHelperContext extends GlTimerHost {
  readonly tracker: WebGl2ResourceTracker;
  readonly extensions: GlExtensions;
  readonly getSize: () => Readonly<{ width: number; height: number }>;
  readonly presentToCanvasTarget: () => void;
}

/** @hime5 effect-three.renderer.webgl2-quad.bound-target */
export interface GlBoundSceneTarget {
  readonly postTargets: Option.Option<GlPostTargets>;
  readonly mrtCount: number;
  readonly attachments: readonly MrtAttachmentSpec[];
  readonly toDefault: boolean;
  readonly viewportColor: Option.Option<WebGLTexture>;
  readonly viewportDepth: Option.Option<WebGLTexture>;
}

const beginGlTimer = (
  gl: WebGL2RenderingContext,
  extOpt: Option.Option<GlTimerQueryExt>,
): Option.Option<WebGLQuery> => {
  if (Option.isNone(extOpt) || !hasGlMethod(gl, "createQuery")) {
    return Option.none();
  }
  const query = gl.createQuery();
  if (Predicate.isNull(query)) {
    return Option.none();
  }
  gl.beginQuery(extOpt.value.TIME_ELAPSED_EXT, query);
  return Option.some(query);
};

const finishGlTimer = (
  host: GlTimerHost,
  queryOpt: Option.Option<WebGLQuery>,
  spec: Readonly<{ name: string; width: number; height: number; startMs: number }>,
): void => {
  if (Option.isSome(host.timerQuery) && Option.isSome(queryOpt)) {
    host.gl.endQuery(host.timerQuery.value.TIME_ELAPSED_EXT);
  }
  const passIndex = host.state.recordPassEntry({
    name: spec.name,
    width: spec.width,
    height: spec.height,
    startMs: spec.startMs,
    deltaMs: currentTimestampMs() - spec.startMs,
  });
  if (Option.isSome(queryOpt) && passIndex >= ZERO) {
    host.pushTimer({ query: queryOpt.value, passIndex });
  }
};

export const runTimedGlPass = <TVal>(
  host: GlTimerHost,
  spec: Readonly<{ name: string; width: number; height: number }>,
  run: () => TVal,
): TVal => {
  if (!host.state.isProfiling()) {
    return run();
  }
  const queryOpt = beginGlTimer(host.gl, host.timerQuery);
  const startMs = currentTimestampMs();
  const result = run();
  finishGlTimer(host, queryOpt, { ...spec, startMs });
  return result;
};

const applySingleTimerResult = (
  host: GlTimerHost,
  item: PendingGlTimerQuery,
  disjoint: boolean,
): void => {
  if (!disjoint && host.gl.getQueryParameter(item.query, host.gl.QUERY_RESULT_AVAILABLE) === true) {
    const raw: unknown = host.gl.getQueryParameter(item.query, host.gl.QUERY_RESULT);
    if (Predicate.isNumber(raw) && Number.isFinite(raw)) {
      host.state.updatePassTimingDelta(item.passIndex, raw / NANOS_PER_MS);
    }
  }
  host.gl.deleteQuery(item.query);
};

export const resolvePendingGlTimers = (host: GlTimerHost): void => {
  const entries = host.drainTimers();
  if (entries.length === ZERO || Option.isNone(host.timerQuery)) {
    return;
  }
  if (hasGlMethod(host.gl, "finish")) {
    host.gl.finish();
  }
  const disjoint = host.gl.getParameter(host.timerQuery.value.GPU_DISJOINT_EXT) === true;
  for (const item of entries) {
    applySingleTimerResult(host, item, disjoint);
  }
};

export const invokeGlMaterialHooks = (
  entry: GlMaterialProgramEntry,
  material: MaterialDescriptor,
  spec: Readonly<{ object: unknown; frameId: number }>,
): void => {
  for (const upd of entry.onObjectUpdates) {
    upd(spec);
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ object: spec.object, frameId: spec.frameId });
  }
};

export const bindGlProgramUserResources = (
  ctx: GlPassHelperContext,
  entry: GlMaterialProgramEntry,
): void => {
  bindGlUserUniforms(ctx.gl, entry.program, entry.userUniforms);
  bindGlUserTextures(ctx.gl, entry.program, {
    textures: entry.userTextures,
    resolveTexture: (raw) => ctx.tracker.resolveAnyTexture(raw),
    whiteTexture: ctx.tracker.getWhiteTexture(),
  });
};

const setQuadUniform1f = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; value: number }>,
): void => {
  const loc = gl.getUniformLocation(program, spec.name);
  if (Predicate.isNotNull(loc)) {
    gl.uniform1f(loc, spec.value);
  }
};

const bindQuadWhiteSampler = (ctx: GlPassHelperContext, program: WebGLProgram): void => {
  const albLoc = ctx.gl.getUniformLocation(program, "uAlbedoMap");
  if (Predicate.isNotNull(albLoc)) {
    ctx.gl.uniform1i(albLoc, ZERO);
  }
  const white = ctx.tracker.getWhiteTexture();
  if (Option.isSome(white)) {
    ctx.gl.activeTexture(ctx.gl.TEXTURE0);
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, white.value);
  }
};

const bindQuadBaseUniforms = (
  ctx: GlPassHelperContext,
  program: WebGLProgram,
  spec: Readonly<{
    material: MaterialDescriptor;
    dims: Readonly<{ width: number; height: number }>;
  }>,
): void => {
  const colLoc = ctx.gl.getUniformLocation(program, "uBaseColor");
  if (Predicate.isNotNull(colLoc)) {
    ctx.gl.uniform3f(
      colLoc,
      spec.material.color.red,
      spec.material.color.green,
      spec.material.color.blue,
    );
  }
  setQuadUniform1f(ctx.gl, program, { name: "uOpacity", value: spec.material.opacity });
  setQuadUniform1f(ctx.gl, program, {
    name: "uExposure",
    value: ctx.state.getToneMappingExposure(),
  });
  setQuadUniform1f(ctx.gl, program, { name: "uHasAlbedoMap", value: ZERO });
  bindQuadWhiteSampler(ctx, program);
  bindGlResolutionUniform(ctx.gl, program, spec.dims);
};

const resolveQuadTarget = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle | null,
): Readonly<{
  fbo: WebGLFramebuffer | null;
  dims: Readonly<{ width: number; height: number }>;
  drawBuffers: readonly number[];
  attachments: readonly MrtAttachmentSpec[];
}> => {
  if (Predicate.isNotNull(target)) {
    const rtGl = ctx.tracker.ensureRenderTarget(target);
    if (Option.isSome(rtGl)) {
      return {
        fbo: rtGl.value.framebuffer,
        dims: { width: rtGl.value.width, height: rtGl.value.height },
        drawBuffers: rtGl.value.drawBuffers,
        attachments: rtGl.value.attachments,
      };
    }
  }
  return { fbo: GL_NULL, dims: ctx.getSize(), drawBuffers: [], attachments: [] };
};

const setupQuadPipelineState = (
  ctx: GlPassHelperContext,
  dest: ReturnType<typeof resolveQuadTarget>,
  material: MaterialDescriptor,
): void => {
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, dest.fbo);
  if (dest.drawBuffers.length > ZERO) {
    ctx.gl.drawBuffers(dest.drawBuffers);
  }
  applyGlViewportRect(ctx.gl, ctx.state.getActiveViewport(), dest.dims);
  applyMaterialGlState(ctx.gl, {
    ...material,
    depthTest: false,
    depthWrite: false,
    side: "double",
  });
  applyMrtAttachmentBlendModes(ctx.gl, ctx.extensions.drawBuffersIndexed, {
    material,
    attachments: dest.attachments,
  });
};

const drawFsQuadPass = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    dest: ReturnType<typeof resolveQuadTarget>;
    material: MaterialDescriptor;
    progEntry: GlMaterialProgramEntry;
    fsVao: WebGLVertexArrayObject;
  }>,
): void => {
  setupQuadPipelineState(ctx, spec.dest, spec.material);
  ctx.gl.useProgram(spec.progEntry.program);
  bindQuadBaseUniforms(ctx, spec.progEntry.program, {
    material: spec.material,
    dims: spec.dest.dims,
  });
  bindGlProgramUserResources(ctx, spec.progEntry);
  ctx.gl.bindVertexArray(spec.fsVao);
  ctx.gl.drawArrays(ctx.gl.TRIANGLES, ZERO, THREE);
  ctx.gl.bindVertexArray(GL_NULL);
};

export const runGlFullscreenQuad = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle | null,
  materialInput: MaterialInput,
): void => {
  const fsVao = ctx.tracker.getFullscreenVao();
  const dest = resolveQuadTarget(ctx, target);
  const material = normalizeMaterialInput(materialInput);
  const progEntry = ctx.tracker.getMaterialProgram({
    material,
    toneMapping: ctx.state.getToneMapping(),
    layout: { key: "", extras: [] },
    mrtAttachmentCount: Math.max(ONE, dest.drawBuffers.length),
    fullscreenQuad: true,
  });
  if (Option.isNone(fsVao) || Option.isNone(progEntry)) {
    return;
  }
  invokeGlMaterialHooks(progEntry.value, material, {
    object: materialInput,
    frameId: ctx.state.getFrameId(),
  });
  runTimedGlPass(
    ctx,
    { name: "fullscreen-quad", width: dest.dims.width, height: dest.dims.height },
    () => {
      drawFsQuadPass(ctx, { dest, material, progEntry: progEntry.value, fsVao: fsVao.value });
    },
  );
  if (Predicate.isNull(target)) {
    ctx.presentToCanvasTarget();
  }
};

const bindActiveCustomRt = (ctx: GlPassHelperContext): Option.Option<GlBoundSceneTarget> =>
  ctx.state.getActiveRenderTarget().pipe(
    Option.flatMap((activeRt) => ctx.tracker.ensureRenderTarget(activeRt)),
    Option.map((rtGl) => {
      ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, rtGl.framebuffer);
      if (rtGl.drawBuffers.length > ZERO) {
        ctx.gl.drawBuffers(rtGl.drawBuffers);
      }
      return {
        postTargets: Option.none(),
        mrtCount: Math.max(ONE, rtGl.drawBuffers.length),
        attachments: rtGl.attachments,
        toDefault: false,
        viewportColor: Option.fromUndefinedOr(rtGl.colorTextures[ZERO]),
        viewportDepth: rtGl.depthTexture,
      };
    }),
  );

export const bindGlSceneFramebuffer = (
  ctx: GlPassHelperContext,
  size: Readonly<{ width: number; height: number }>,
  hasPost: boolean,
): GlBoundSceneTarget => {
  const custom = bindActiveCustomRt(ctx);
  if (Option.isSome(custom)) {
    return custom.value;
  }
  if (hasPost) {
    const postTargets = ctx.tracker.ensurePostTargets(size.width, size.height);
    if (Option.isSome(postTargets)) {
      ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, postTargets.value.scene.framebuffer);
      return {
        postTargets,
        mrtCount: ONE,
        attachments: [],
        toDefault: true,
        viewportColor: Option.some(postTargets.value.scene.colorTexture),
        viewportDepth: Option.none(),
      };
    }
  }
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, GL_NULL);
  return {
    postTargets: Option.none(),
    mrtCount: ONE,
    attachments: [],
    toDefault: true,
    viewportColor: Option.none(),
    viewportDepth: Option.none(),
  };
};

export const finishGlPostAndPresent = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    bound: GlBoundSceneTarget;
    enabledPasses: ReturnType<typeof collectEnabledPasses>;
    size: Readonly<{ width: number; height: number }>;
  }>,
): void => {
  ctx.tracker.setViewportTextures(spec.bound.viewportColor, spec.bound.viewportDepth);
  if (Option.isSome(spec.bound.postTargets)) {
    const targets = spec.bound.postTargets.value;
    runTimedGlPass(ctx, { name: "post", width: spec.size.width, height: spec.size.height }, () => {
      runGlPostChain(
        {
          gl: ctx.gl,
          getPostProgram: (pass) => ctx.tracker.getPostProgram(pass),
          getFullscreenVao: () => ctx.tracker.getFullscreenVao(),
          getSize: ctx.getSize,
        },
        spec.enabledPasses,
        targets,
      );
    });
  }
  if (spec.bound.toDefault) {
    ctx.presentToCanvasTarget();
  }
};

export const readGlRtPixels = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle,
  region?: PixelReadRegion,
): Uint8Array => {
  const rtGl = ctx.tracker.ensureRenderTarget(target);
  if (Option.isNone(rtGl)) {
    return new Uint8Array(ZERO);
  }
  return readGlPixelsOptionalRegion(
    ctx.gl,
    {
      fbo: rtGl.value.framebuffer,
      width: rtGl.value.width,
      height: rtGl.value.height,
      format: resolveGlRtReadFormat(target),
    },
    region,
  );
};
