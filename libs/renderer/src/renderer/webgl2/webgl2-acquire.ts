import { WHOLE } from "@effect-three/numbers";
import { Effect, Option, Predicate, String as EffString } from "effect";

import type { DeviceLostInfo } from "#/renderer/contract.ts";
import { RendererError } from "#/renderer/scene-input/index.ts";
import type { CanvasSurface, RendererConfig } from "#/renderer/scene-input/index.ts";
import { detectEmulatedRenderer } from "#/renderer/targets/index.ts";
import { makeWebGl2Clock } from "#/renderer/timing/index.ts";
import type { GpuClock } from "#/renderer/timing/index.ts";
import type { BackendInfo } from "#/types.ts";

export {
  blitCanvasToTarget,
  quadMaterialFor,
  syncCanvasPixelDimensions,
} from "#/renderer/targets/index.ts";
export type { MrtAttachmentSpec } from "#/types.ts";
export type { PixelReadRegion } from "#/renderer/scene-input/index.ts";

/** @hime5 effect-three.renderer.webgl2-acquire.timer-ext */
export interface GlTimerQueryExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/** @hime5 effect-three.renderer.webgl2-acquire.parallel-ext */
export interface GlParallelCompileExt {
  readonly COMPLETION_STATUS_KHR: number;
}

/** @hime5 effect-three.renderer.webgl2-acquire.indexed-blend-ext */
export interface GlDrawBuffersIndexedExt {
  readonly enableiOES: (target: number, index: number) => void;
  readonly disableiOES: (target: number, index: number) => void;
  readonly blendEquationSeparateiOES: (buf: number, color: number, alpha: number) => void;
  readonly blendFuncSeparateiOES: (
    buf: number,
    ...factors: readonly [src: number, dst: number, srcAlpha: number, dstAlpha: number]
  ) => void;
}

/** @hime5 effect-three.renderer.webgl2-acquire.extensions */
export interface GlExtensions {
  readonly colorBufferFloat: boolean;
  readonly textureFloatLinear: boolean;
  readonly clipDistance: boolean;
  readonly timerQuery: Option.Option<GlTimerQueryExt>;
  readonly gpuClock: Option.Option<GpuClock>;
  readonly parallelCompile: Option.Option<GlParallelCompileExt>;
  readonly drawBuffersIndexed: Option.Option<GlDrawBuffersIndexedExt>;
}

const isWebGl2Context = Predicate.compose(
  Predicate.isObject,
  (value): value is WebGL2RenderingContext & typeof value =>
    "createVertexArray" in value && "readPixels" in value,
);

const isDomCanvas = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
): canvas is HTMLCanvasElement | OffscreenCanvas =>
  (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas);

export const hasGlMethod = (gl: unknown, name: string): boolean =>
  Predicate.isObject(gl) && Predicate.isFunction(gl[name]);

const safeGetExtension = (gl: WebGL2RenderingContext, name: string): unknown => {
  if (!hasGlMethod(gl, "getExtension")) {
    return Option.getOrNull(Option.none());
  }
  return gl.getExtension(name);
};

const readTimerQueryExt = (gl: WebGL2RenderingContext): Option.Option<GlTimerQueryExt> => {
  const raw = safeGetExtension(gl, "EXT_disjoint_timer_query_webgl2");
  if (
    Predicate.isObject(raw) &&
    Predicate.isNumber(raw["TIME_ELAPSED_EXT"]) &&
    Predicate.isNumber(raw["GPU_DISJOINT_EXT"])
  ) {
    return Option.some({
      TIME_ELAPSED_EXT: raw["TIME_ELAPSED_EXT"],
      GPU_DISJOINT_EXT: raw["GPU_DISJOINT_EXT"],
    });
  }
  return Option.none();
};

const readParallelCompileExt = (
  gl: WebGL2RenderingContext,
): Option.Option<GlParallelCompileExt> => {
  const raw = safeGetExtension(gl, "KHR_parallel_shader_compile");
  if (Predicate.isObject(raw) && Predicate.isNumber(raw["COMPLETION_STATUS_KHR"])) {
    return Option.some({ COMPLETION_STATUS_KHR: raw["COMPLETION_STATUS_KHR"] });
  }
  return Option.none();
};

const isIndexedBlendExt = Predicate.compose(
  Predicate.isObject,
  (raw): raw is GlDrawBuffersIndexedExt & typeof raw =>
    Predicate.isFunction(raw["enableiOES"]) &&
    Predicate.isFunction(raw["disableiOES"]) &&
    Predicate.isFunction(raw["blendEquationSeparateiOES"]) &&
    Predicate.isFunction(raw["blendFuncSeparateiOES"]),
);

const readDrawBuffersIndexedExt = (
  gl: WebGL2RenderingContext,
): Option.Option<GlDrawBuffersIndexedExt> => {
  const raw = safeGetExtension(gl, "OES_draw_buffers_indexed");
  if (isIndexedBlendExt(raw)) {
    return Option.some(raw);
  }
  return Option.none();
};

const enableGlExtensions = (gl: WebGL2RenderingContext): GlExtensions => {
  const timerQuery = readTimerQueryExt(gl);
  return {
    colorBufferFloat: Predicate.isNotNullish(safeGetExtension(gl, "EXT_color_buffer_float")),
    textureFloatLinear: Predicate.isNotNullish(safeGetExtension(gl, "OES_texture_float_linear")),
    clipDistance: Predicate.isNotNullish(safeGetExtension(gl, "WEBGL_clip_cull_distance")),
    timerQuery,
    gpuClock: timerQuery.pipe(Option.map((extension) => makeWebGl2Clock(gl, extension))),
    parallelCompile: readParallelCompileExt(gl),
    drawBuffersIndexed: readDrawBuffersIndexedExt(gl),
  };
};

const configureCanvasSize = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  config: RendererConfig,
): Readonly<{ width: number; height: number }> => {
  const width = Math.max(WHOLE, Math.round(config.width * config.pixelRatio));
  const height = Math.max(WHOLE, Math.round(config.height * config.pixelRatio));
  if (isDomCanvas(canvas)) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height };
};

const pageCanvas: Effect.Effect<Option.Option<HTMLCanvasElement>> = Effect.sync(() => {
  if (typeof document === "undefined") {
    return Option.none();
  }
  return Option.some(document.createElement("canvas"));
});

export const acquireGlCanvas = ({
  canvas,
}: RendererConfig): Effect.Effect<
  Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface>
> => {
  if (Predicate.isNotUndefined(canvas)) {
    return Effect.succeedSome(canvas);
  }
  return pageCanvas;
};

const getWebGl2Raw = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  opts: Readonly<{ preserveDrawingBuffer: boolean; antialias: boolean }>,
): unknown => {
  if (isDomCanvas(canvas)) {
    return canvas.getContext("webgl2", opts);
  }
  return canvas.getContext("webgl2", opts);
};

export const acquireGlContext = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  config: RendererConfig,
): Effect.Effect<
  Readonly<{ gl: WebGL2RenderingContext; width: number; height: number; extensions: GlExtensions }>,
  RendererError
> =>
  Effect.suspend(() => {
    const { width, height } = configureCanvasSize(canvas, config);
    const ctx = getWebGl2Raw(canvas, {
      preserveDrawingBuffer: config.preserveDrawingBuffer,
      antialias: false,
    });
    if (!isWebGl2Context(ctx)) {
      return Effect.fail(
        RendererError.make({
          backend: "webgl2",
          message: "Failed to acquire WebGL2RenderingContext from canvas.",
        }),
      );
    }
    return Effect.succeed({ gl: ctx, width, height, extensions: enableGlExtensions(ctx) });
  });

const readDebugParam = (gl: WebGL2RenderingContext, rawEnum: unknown, fallback: string): string => {
  if (Predicate.isNumber(rawEnum)) {
    return String(gl.getParameter(rawEnum) ?? fallback);
  }
  return fallback;
};

const readUnmaskedGlInfo = (
  gl: WebGL2RenderingContext,
  fallback: Readonly<{ vendor: string; desc: string }>,
): Readonly<{ vendor: string; desc: string }> => {
  const dbg = safeGetExtension(gl, "WEBGL_debug_renderer_info");
  if (!Predicate.isObject(dbg)) {
    return fallback;
  }
  return {
    vendor: readDebugParam(gl, dbg["UNMASKED_VENDOR_WEBGL"], fallback.vendor),
    desc: readDebugParam(gl, dbg["UNMASKED_RENDERER_WEBGL"], fallback.desc),
  };
};

export const readGlBackendInfo = (gl: WebGL2RenderingContext): BackendInfo => {
  const info = readUnmaskedGlInfo(gl, {
    vendor: String(gl.getParameter(gl.VENDOR) ?? ""),
    desc: String(gl.getParameter(gl.RENDERER) ?? "webgl2"),
  });
  const emulated = detectEmulatedRenderer(info.desc);
  return {
    backend: "webgl2",
    isWebGpu: false,
    isEmulated: emulated,
    coordinateSystem: "webgl2",
    hasTimestampQueries: Option.isSome(readTimerQueryExt(gl)),
    adapter: {
      vendor: info.vendor,
      architecture: "",
      description: info.desc,
      isFallbackAdapter: emulated,
    },
  };
};

const glStageForSource = (gl: WebGL2RenderingContext, shaderSource: string): number => {
  if (EffString.includes("gl_Position")(shaderSource)) {
    return gl.VERTEX_SHADER;
  }
  return gl.FRAGMENT_SHADER;
};

export const compileGlShaderSource = (gl: WebGL2RenderingContext, shaderSource: string): number => {
  if (!EffString.startsWith("#version")(shaderSource)) {
    return shaderSource.length;
  }
  const shader = gl.createShader(glStageForSource(gl, shaderSource));
  if (Predicate.isNotNull(shader)) {
    gl.shaderSource(shader, shaderSource);
    gl.compileShader(shader);
    gl.deleteShader(shader);
  }
  return shaderSource.length;
};

export const subscribeGlDeviceLost = (
  canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  handler: (info: DeviceLostInfo) => void,
): (() => void) => {
  if (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) {
    const listener = (): void => {
      handler({ reason: "webglcontextlost", message: "WebGL2 context lost" });
    };
    canvas.addEventListener("webglcontextlost", listener);
    return (): void => {
      canvas.removeEventListener("webglcontextlost", listener);
    };
  }
  let active = true;
  return (): void => {
    active = !active;
  };
};
