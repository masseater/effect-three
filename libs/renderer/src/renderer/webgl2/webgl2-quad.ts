import { NOTHING, NO_ITEMS, TRIANGLE_CORNERS } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { NO_ENVIRONMENT } from "#/renderer/environment/index.ts";
import type { EnvironmentUniforms } from "#/renderer/environment/index.ts";
import type { PackedLights, RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import type {
  MaterialDescriptor,
  MaterialInput,
  MrtAttachmentSpec,
  RenderTargetHandle,
} from "#/types.ts";

import { hasGlMethod, quadMaterialFor } from "./webgl2-acquire.ts";
import type { GlExtensions, PixelReadRegion } from "./webgl2-acquire.ts";
import { runGlPostChain } from "./webgl2-fbo.ts";
import type { GlPostTargets, collectEnabledPasses } from "./webgl2-fbo.ts";
import type { GlMaterialProgramEntry, WebGl2ResourceTracker } from "./webgl2-resources.ts";
import { presentGlTexToDefaultCanvas } from "./webgl2-scene-bind.ts";
import type { GlBoundSceneTarget, GlViewportSnapSession } from "./webgl2-scene-bind.ts";
import {
  GL_NULL,
  applyGlViewportRect,
  applyMaterialGlState,
  applyMrtAttachmentBlendModes,
  bindGlEnvironment,
  bindGlResolutionUniform,
  bindGlTables,
  bindGlUserTextures,
  bindGlUserUniforms,
  openGlSurface,
  readGlPixelsOptionalRegion,
  regenerateTargetLevels,
  resolveGlRtReadFormat,
} from "./webgl2-state.ts";

export { PLAIN_OUTPUT } from "#/renderer/frame-state/index.ts";
export { bindGlSceneFramebuffer } from "./webgl2-scene-bind.ts";
export type { GlBoundSceneTarget } from "./webgl2-scene-bind.ts";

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
  readonly extensions: GlExtensions;
  readonly pushTimer: (item: PendingGlTimerQuery) => void;
  readonly drainTimers: () => readonly PendingGlTimerQuery[];
}

/** @hime5 effect-three.renderer.webgl2-quad.ctx */
export interface GlPassHelperContext extends GlTimerHost {
  readonly tracker: WebGl2ResourceTracker;
  readonly getSize: () => Readonly<{ width: number; height: number }>;
  readonly presentToCanvasTarget: () => void;
}

const beginGlTimer = ({
  gl,
  extensions: { timerQuery: extOpt, gpuClock },
}: GlTimerHost): Option.Option<WebGLQuery> => {
  if (Option.exists(gpuClock, (clock) => clock.isRunning())) {
    return Option.none();
  }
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
  if (Option.isSome(host.extensions.timerQuery) && Option.isSome(queryOpt)) {
    host.gl.endQuery(host.extensions.timerQuery.value.TIME_ELAPSED_EXT);
  }
  const passIndex = host.state.recordPassEntry({
    name: spec.name,
    width: spec.width,
    height: spec.height,
    startMs: spec.startMs,
    deltaMs: host.state.timestampMs() - spec.startMs,
  });
  if (Option.isSome(queryOpt) && passIndex >= NOTHING) {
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
  const queryOpt = beginGlTimer(host);
  const startMs = host.state.timestampMs();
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
  if (entries.length === NO_ITEMS || Option.isNone(host.extensions.timerQuery)) {
    return;
  }
  if (hasGlMethod(host.gl, "finish")) {
    host.gl.finish();
  }
  const disjoint = host.gl.getParameter(host.extensions.timerQuery.value.GPU_DISJOINT_EXT) === true;
  for (const item of entries) {
    applySingleTimerResult(host, item, disjoint);
  }
};

export const invokeGlMaterialHooks = (
  entry: GlMaterialProgramEntry,
  material: MaterialDescriptor,
  spec: Readonly<{ object: unknown; frameId: number }>,
): GlMaterialProgramEntry => {
  for (const upd of entry.onObjectUpdates) {
    upd(spec);
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ object: spec.object, frameId: spec.frameId });
  }
  return entry;
};

/** @hime5 effect-three.renderer.webgl2-quad.surroundings */
interface GlSurroundings {
  readonly environment: EnvironmentUniforms;
  readonly areaTable: PackedLights["areaTable"];
}

/** @hime5 effect-three.renderer.webgl2-quad.no-surroundings */
export const NO_SURROUNDINGS: GlSurroundings = {
  environment: NO_ENVIRONMENT,
  areaTable: Option.none(),
};

export const bindGlProgramUserResources = (
  ctx: GlPassHelperContext,
  entry: GlMaterialProgramEntry,
  { environment, areaTable }: GlSurroundings,
): void => {
  bindGlEnvironment(ctx.gl, entry.program, {
    environment,
    resolveTexture: (raw) => ctx.tracker.resolveAnyTexture(raw),
  });
  bindGlTables(ctx.gl, entry.program, {
    areaTable,
    resolveTexture: (texture) => ctx.tracker.getTexture(texture),
  });
  bindGlUserUniforms(ctx.gl, entry.program, entry.userUniforms);
  bindGlUserTextures(ctx.gl, entry.program, {
    textures: entry.userTextures,
    resolveTexture: (raw) => ctx.tracker.resolveAnyTexture(raw),
    whiteTexture: ctx.tracker.getWhiteTexture(),
    isTargetTexture: (texture) => ctx.tracker.isTargetTexture(texture),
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
    ctx.gl.uniform1i(albLoc, NOTHING);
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
  setQuadUniform1f(ctx.gl, program, { name: "uHasAlbedoMap", value: 0 });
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
        fbo: rtGl.value.drawn.framebuffer,
        dims: { width: rtGl.value.width, height: rtGl.value.height },
        drawBuffers: rtGl.value.drawBuffers,
        attachments: ctx.state.outputs.attachments(Option.some(target)),
      };
    }
  }
  return { fbo: GL_NULL, dims: ctx.getSize(), drawBuffers: [], attachments: [] };
};

const setupQuadPipelineState = (
  ctx: GlPassHelperContext,
  dest: ReturnType<typeof resolveQuadTarget>,
  {
    material,
    target,
  }: Readonly<{ material: MaterialDescriptor; target: RenderTargetHandle | null }>,
): void => {
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, dest.fbo);
  if (dest.drawBuffers.length > NO_ITEMS) {
    ctx.gl.drawBuffers(dest.drawBuffers);
  }
  applyGlViewportRect(ctx.gl, ctx.state.getActiveViewport(), dest.dims);
  openGlSurface(ctx.gl, ctx.state.clearing.open(Option.fromNullOr(target)));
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
    target: RenderTargetHandle | null;
    material: MaterialDescriptor;
    progEntry: GlMaterialProgramEntry;
    fsVao: WebGLVertexArrayObject;
  }>,
): void => {
  setupQuadPipelineState(ctx, spec.dest, spec);
  ctx.gl.useProgram(spec.progEntry.program);
  bindQuadBaseUniforms(ctx, spec.progEntry.program, {
    material: spec.material,
    dims: spec.dest.dims,
  });
  bindGlProgramUserResources(ctx, spec.progEntry, NO_SURROUNDINGS);
  ctx.gl.bindVertexArray(spec.fsVao);
  ctx.gl.drawArrays(ctx.gl.TRIANGLES, NOTHING, TRIANGLE_CORNERS);
  ctx.gl.bindVertexArray(GL_NULL);
};

const finishGlTarget = (ctx: GlPassHelperContext, target: RenderTargetHandle | null): void => {
  if (Predicate.isNull(target)) {
    ctx.presentToCanvasTarget();
    return;
  }
  const drawn = ctx.tracker.ensureRenderTarget(target);
  if (Option.isSome(drawn)) {
    drawn.value.drawn.resolve();
    regenerateTargetLevels(ctx.gl, target, drawn.value.colorTextures);
  }
};

export const runGlFullscreenQuad = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle | null,
  materialInput: MaterialInput,
): void => {
  const fsVao = ctx.tracker.getFullscreenVao();
  const dest = resolveQuadTarget(ctx, target);
  const material = quadMaterialFor(target, materialInput);
  const progEntry = ctx.tracker.getMaterialProgram({
    material,
    toneMapping: ctx.state.getToneMapping(),
    layout: { key: "", extras: [] },
    outputs: ctx.state.outputs.plan(Option.fromNullOr(target)),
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
      drawFsQuadPass(ctx, {
        dest,
        target,
        material,
        progEntry: progEntry.value,
        fsVao: fsVao.value,
      });
    },
  );
  finishGlTarget(ctx, target);
};

const presentGlOffscreenTarget = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    targets: GlPostTargets;
    enabledPasses: ReturnType<typeof collectEnabledPasses>;
    blitSceneToCanvas: boolean;
    size: Readonly<{ width: number; height: number }>;
  }>,
): void => {
  if (spec.enabledPasses.length > NO_ITEMS) {
    runTimedGlPass(ctx, { name: "post", width: spec.size.width, height: spec.size.height }, () => {
      runGlPostChain(
        {
          gl: ctx.gl,
          getPostProgram: (pass) => ctx.tracker.getPostProgram(pass),
          getFullscreenVao: () => ctx.tracker.getFullscreenVao(),
          getSize: ctx.getSize,
        },
        spec.enabledPasses,
        spec.targets,
      );
    });
    return;
  }
  if (!spec.blitSceneToCanvas) {
    return;
  }
  const copyProg = ctx.tracker.getCopyQuadProgram();
  const fsVao = ctx.tracker.getFullscreenVao();
  if (Option.isSome(copyProg) && Option.isSome(fsVao)) {
    presentGlTexToDefaultCanvas(ctx.gl, {
      colorTexture: spec.targets.scene.colorTexture,
      program: copyProg.value,
      vao: fsVao.value,
      size: spec.size,
    });
  }
};

export const finishGlPostAndPresent = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    bound: GlBoundSceneTarget;
    enabledPasses: ReturnType<typeof collectEnabledPasses>;
    size: Readonly<{ width: number; height: number }>;
    snapSession: GlViewportSnapSession;
  }>,
): void => {
  spec.snapSession.finishSnapshot();
  if (Option.isSome(spec.bound.postTargets)) {
    presentGlOffscreenTarget(ctx, {
      targets: spec.bound.postTargets.value,
      enabledPasses: spec.enabledPasses,
      blitSceneToCanvas: spec.bound.blitSceneToCanvas,
      size: spec.size,
    });
  }
  const target = ctx.state.getActiveRenderTarget();
  if (spec.bound.toDefault || Option.isSome(target)) {
    finishGlTarget(ctx, Option.getOrNull(target));
  }
};

export const readGlRtPixels = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle,
  region?: PixelReadRegion,
): Uint8Array => {
  const rtGl = ctx.tracker.ensureRenderTarget(target);
  if (Option.isNone(rtGl)) {
    return new Uint8Array(NOTHING);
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
