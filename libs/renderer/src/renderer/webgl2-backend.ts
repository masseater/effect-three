import { FOUR, ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { Effect, Number as EffNumber, Option, Predicate, String as EffString } from "effect";
import type { Fiber, Scope } from "effect";

import { countEnabledPasses } from "#/postprocessing/index.ts";
import type { PostPassDescriptor } from "#/types.ts";

import { createHeadlessRendererService } from "./headless-backend.ts";
import { RendererError, combineFlags } from "./scene-types.ts";
import type {
  CanvasSurface,
  GpuRendererService,
  PixelReadRegion,
  RendererConfig,
  SceneRenderInput,
} from "./scene-types.ts";
import {
  clampPixelRegion,
  collectSceneDrawItems,
  packSceneLights,
  resolveAlbedoTexture,
} from "./scene-utils.ts";
import type { PackedLights, SceneDrawItem } from "./scene-utils.ts";
import { makeBackendService, noopDispatchCompute } from "./service-shell.ts";
import { createWebGl2Tracker } from "./webgl2-resources.ts";
import type { GlPostTargets, WebGl2ResourceTracker } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyMaterialGlState,
  bindGlLightUniforms,
  bindGlMaterialUniforms,
  computeGlViewProj,
} from "./webgl2-state.ts";

/** @hime5 effect-three.renderer.webgl2.draw-ctx */
interface GlRenderContext {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  readonly tracker: WebGl2ResourceTracker;
  readonly config: RendererConfig;
  readonly fallbackWidth: number;
  readonly fallbackHeight: number;
}

const currentGlSize = (ctx: GlRenderContext): Readonly<{ width: number; height: number }> => {
  let width = ctx.fallbackWidth;
  if (ctx.canvas.width > ZERO) {
    width = Math.trunc(ctx.canvas.width);
  } else if (ctx.gl.drawingBufferWidth > ZERO) {
    width = Math.trunc(ctx.gl.drawingBufferWidth);
  }
  let height = ctx.fallbackHeight;
  if (ctx.canvas.height > ZERO) {
    height = Math.trunc(ctx.canvas.height);
  } else if (ctx.gl.drawingBufferHeight > ZERO) {
    height = Math.trunc(ctx.gl.drawingBufferHeight);
  }
  return { width: Math.max(ONE, width), height: Math.max(ONE, height) };
};

const isWebGl2Context = (value: unknown): value is WebGL2RenderingContext =>
  Predicate.isObject(value) && "createVertexArray" in value && "readPixels" in value;

const isDomCanvas = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
): canvas is HTMLCanvasElement | OffscreenCanvas =>
  (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas);

const configureCanvasSize = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  config: RendererConfig,
): Readonly<{ width: number; height: number }> => {
  const width = Math.max(ONE, Math.round(config.width * config.pixelRatio));
  const height = Math.max(ONE, Math.round(config.height * config.pixelRatio));
  if (isDomCanvas(canvas)) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height };
};

const acquireCanvas = (
  config: RendererConfig,
): Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface> => {
  if (Predicate.isNotUndefined(config.canvas)) {
    return Option.some(config.canvas);
  }
  if (typeof document !== "undefined") {
    return Option.some(document.createElement("canvas"));
  }
  return Option.none();
};

const requestCanvasGlContext = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  preserveDrawingBuffer: boolean,
): unknown => {
  const opts = { preserveDrawingBuffer, antialias: false };
  if (isDomCanvas(canvas)) {
    return canvas.getContext("webgl2", opts);
  }
  return canvas.getContext("webgl2", opts);
};

const acquireGlContext = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  config: RendererConfig,
): Effect.Effect<
  Readonly<{ gl: WebGL2RenderingContext; width: number; height: number }>,
  RendererError
> =>
  Effect.suspend(() => {
    const { width, height } = configureCanvasSize(canvas, config);
    const ctx = requestCanvasGlContext(canvas, config.preserveDrawingBuffer);
    if (!isWebGl2Context(ctx)) {
      return Effect.fail(
        RendererError.make({
          backend: "webgl2",
          message: "Failed to acquire WebGL2RenderingContext from canvas.",
        }),
      );
    }
    return Effect.succeed({ gl: ctx, width, height });
  });

const clearGlTarget = (gl: WebGL2RenderingContext, input: SceneRenderInput): void => {
  let red = ZERO;
  let green = ZERO;
  let blue = ZERO;
  if (Predicate.isNotUndefined(input.clearColor)) {
    ({ red, green, blue } = input.clearColor);
  }
  gl.clearColor(red, green, blue, input.clearAlpha ?? ONE);
  gl.depthMask(true);
  gl.clear(combineFlags([gl.COLOR_BUFFER_BIT, gl.DEPTH_BUFFER_BIT]));
};

const bindFallbackWhite = (gl: WebGL2RenderingContext, tracker: WebGl2ResourceTracker): number => {
  const fallback = tracker.getWhiteTexture();
  if (Option.isSome(fallback)) {
    gl.bindTexture(gl.TEXTURE_2D, fallback.value);
  }
  return ZERO;
};

const bindAlbedoTexture = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
  materialId: string,
): number => {
  const { gl, tracker } = ctx;
  const texDesc = resolveAlbedoTexture(input.textures, materialId);
  gl.activeTexture(gl.TEXTURE0);
  if (Option.isSome(texDesc)) {
    const glTex = tracker.getTexture(texDesc.value);
    if (Option.isSome(glTex)) {
      gl.bindTexture(gl.TEXTURE_2D, glTex.value);
      return ONE;
    }
  }
  return bindFallbackWhite(gl, tracker);
};

const resolveGlIndexCount = (item: SceneDrawItem, totalIndices: number): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(totalIndices - item.indexStart, {
      minimum: ZERO,
      maximum: item.indexCount,
    });
  }
  return totalIndices;
};

const issueIndexedDraw = (
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject,
  range: Readonly<{ start: number; count: number }>,
): number => {
  gl.bindVertexArray(vao);
  gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_INT, range.start * FOUR);
  return Math.floor(range.count / THREE);
};

const drawSingleGlItem = (
  ctx: GlRenderContext,
  item: SceneDrawItem,
  frame: Readonly<{
    input: SceneRenderInput;
    viewProj: ReturnType<typeof computeGlViewProj>;
    lights: PackedLights;
  }>,
): number => {
  const prog = ctx.tracker.getMaterialProgram(item.material, ctx.config.toneMapping);
  const vaoEntry = ctx.tracker.getGeometryVao(item.geometry);
  if (Option.isNone(prog) || Option.isNone(vaoEntry)) {
    return ZERO;
  }
  ctx.gl.useProgram(prog.value);
  applyMaterialGlState(ctx.gl, item.material);
  bindGlMaterialUniforms(ctx.gl, {
    program: prog.value,
    modelMatrix: item.modelMatrix,
    viewProjMatrix: frame.viewProj,
    material: item.material,
    camera: frame.input.camera,
    exposure: ctx.config.toneMappingExposure,
    hasAlbedoMap: bindAlbedoTexture(ctx, frame.input, item.material.id),
  });
  bindGlLightUniforms(ctx.gl, prog.value, frame.lights);
  const count = resolveGlIndexCount(item, vaoEntry.value.indexCount);
  return issueIndexedDraw(ctx.gl, vaoEntry.value.vao, { start: item.indexStart, count });
};

const drawSceneItems = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number }> => {
  const draws = collectSceneDrawItems(input);
  const frame = {
    input,
    viewProj: computeGlViewProj(input.camera),
    lights: packSceneLights(input.lights),
  };
  let triangles = ZERO;
  for (const item of draws) {
    triangles += drawSingleGlItem(ctx, item, frame);
  }
  ctx.gl.bindVertexArray(GL_NULL);
  return { drawCalls: draws.length, triangles };
};

const preparePostPassState = (
  ctx: GlRenderContext,
  io: Readonly<{ inputTex: WebGLTexture; targetFbo: WebGLFramebuffer | null }>,
): void => {
  const { gl } = ctx;
  const size = currentGlSize(ctx);
  gl.bindFramebuffer(gl.FRAMEBUFFER, io.targetFbo);
  gl.viewport(ZERO, ZERO, size.width, size.height);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, io.inputTex);
};

const bindPostPassUniforms = (
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  strength: number,
): void => {
  const texLoc = gl.getUniformLocation(prog, "pass_tex");
  if (Predicate.isNotNull(texLoc)) {
    gl.uniform1i(texLoc, ZERO);
  }
  const strLoc = gl.getUniformLocation(prog, "pass_strength");
  if (Predicate.isNotNull(strLoc)) {
    gl.uniform1f(strLoc, strength);
  }
};

const runPostPassQuad = (
  ctx: GlRenderContext,
  pass: PostPassDescriptor,
  io: Readonly<{ inputTex: WebGLTexture; targetFbo: WebGLFramebuffer | null }>,
): void => {
  const prog = ctx.tracker.getPostProgram(pass);
  const fsVao = ctx.tracker.getFullscreenVao();
  if (Option.isNone(prog) || Option.isNone(fsVao)) {
    return;
  }
  preparePostPassState(ctx, io);
  ctx.gl.useProgram(prog.value);
  bindPostPassUniforms(ctx.gl, prog.value, pass.strength);
  ctx.gl.bindVertexArray(fsVao.value);
  ctx.gl.drawArrays(ctx.gl.TRIANGLES, ZERO, THREE);
  ctx.gl.bindVertexArray(GL_NULL);
};

const selectPostDestFbo = (
  targets: GlPostTargets,
  isLast: boolean,
  writePing: boolean,
): WebGLFramebuffer | null => {
  if (isLast) {
    return GL_NULL;
  }
  if (writePing) {
    return targets.ping.framebuffer;
  }
  return targets.scene.framebuffer;
};

const selectNextReadTex = (targets: GlPostTargets, writePing: boolean): WebGLTexture => {
  if (writePing) {
    return targets.ping.colorTexture;
  }
  return targets.scene.colorTexture;
};

const runPostChain = (
  ctx: GlRenderContext,
  passes: readonly PostPassDescriptor[],
  targets: GlPostTargets,
): void => {
  let readTex = targets.scene.colorTexture;
  let writePing = true;
  for (let idx = ZERO; idx < passes.length; idx += ONE) {
    const pass = passes[idx];
    if (Predicate.isNotUndefined(pass)) {
      const isLast = idx === passes.length - ONE;
      runPostPassQuad(ctx, pass, {
        inputTex: readTex,
        targetFbo: selectPostDestFbo(targets, isLast, writePing),
      });
      if (!isLast) {
        readTex = selectNextReadTex(targets, writePing);
        writePing = !writePing;
      }
    }
  }
};

const collectEnabledPasses = (input: SceneRenderInput): readonly PostPassDescriptor[] => {
  if (
    Predicate.isUndefined(input.postPipeline) ||
    countEnabledPasses(input.postPipeline) === ZERO
  ) {
    return [];
  }
  const out: PostPassDescriptor[] = [];
  for (const pass of input.postPipeline.passes) {
    if (pass.enabled) {
      out.push(pass);
    }
  }
  return out;
};

const resolveFrameTargets = (
  ctx: GlRenderContext,
  size: Readonly<{ width: number; height: number }>,
  enabledPasses: readonly PostPassDescriptor[],
): Option.Option<GlPostTargets> => {
  if (enabledPasses.length > ZERO) {
    return ctx.tracker.ensurePostTargets(size.width, size.height);
  }
  return Option.none();
};

const bindSceneFbo = (gl: WebGL2RenderingContext, targets: Option.Option<GlPostTargets>): void => {
  if (Option.isSome(targets)) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.value.scene.framebuffer);
    return;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
};

const executeGlFrame = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number }> => {
  const size = currentGlSize(ctx);
  const enabledPasses = collectEnabledPasses(input);
  const targets = resolveFrameTargets(ctx, size, enabledPasses);
  bindSceneFbo(ctx.gl, targets);
  ctx.gl.viewport(ZERO, ZERO, size.width, size.height);
  clearGlTarget(ctx.gl, input);
  const stats = drawSceneItems(ctx, input);
  if (Option.isSome(targets)) {
    runPostChain(ctx, enabledPasses, targets.value);
  }
  return stats;
};

const resolveGlShaderStage = (gl: WebGL2RenderingContext, shaderSource: string): number => {
  if (EffString.includes("gl_Position")(shaderSource)) {
    return gl.VERTEX_SHADER;
  }
  return gl.FRAGMENT_SHADER;
};

const compileGlShaderSource = (gl: WebGL2RenderingContext, shaderSource: string): number => {
  if (!EffString.startsWith("#version")(shaderSource)) {
    return shaderSource.length;
  }
  const shader = gl.createShader(resolveGlShaderStage(gl, shaderSource));
  if (Predicate.isNotNull(shader)) {
    gl.shaderSource(shader, shaderSource);
    gl.compileShader(shader);
    gl.deleteShader(shader);
  }
  return shaderSource.length;
};

const readGlPixels = (ctx: GlRenderContext, region?: PixelReadRegion): Uint8Array => {
  const size = currentGlSize(ctx);
  const clamped = clampPixelRegion(size.width, size.height, region);
  const out = new Uint8Array(clamped.width * clamped.height * FOUR);
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, GL_NULL);
  ctx.gl.readPixels(
    clamped.x,
    clamped.y,
    clamped.width,
    clamped.height,
    ctx.gl.RGBA,
    ctx.gl.UNSIGNED_BYTE,
    out,
  );
  return out;
};

export const createWebGl2RendererService = (
  config: RendererConfig,
): Effect.Effect<GpuRendererService, RendererError, Scope.Scope> =>
  Effect.gen(function* initWebGl2() {
    const canvasOpt = acquireCanvas(config);
    if (Option.isNone(canvasOpt)) {
      return yield* createHeadlessRendererService("webgl2", config);
    }
    const { gl, width, height } = yield* acquireGlContext(canvasOpt.value, config);
    const tracker = createWebGl2Tracker(gl);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        tracker.dispose();
      }),
    );
    const ctx: GlRenderContext = {
      gl,
      canvas: canvasOpt.value,
      tracker,
      config,
      fallbackWidth: width,
      fallbackHeight: height,
    };
    return yield* makeBackendService({
      backend: "webgl2",
      toneMapping: config.toneMapping,
      toneMappingExposure: config.toneMappingExposure,
      renderScene: (input) => Effect.sync(() => executeGlFrame(ctx, input)),
      readPixels: (region) => Effect.sync(() => readGlPixels(ctx, region)),
      dispatchCompute: noopDispatchCompute,
      compileAsync: (shaderSource: string): Effect.Effect<Fiber.Fiber<number>> =>
        Effect.forkChild(Effect.sync(() => compileGlShaderSource(ctx.gl, shaderSource))),
    });
  });
