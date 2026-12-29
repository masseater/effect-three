import { NEG_ONE, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Option, Order, Predicate, Record as EffRecord } from "effect";

import type {
  MaterialDescriptor,
  TextureFormat,
  TextureHandleLike,
  ToneMappingKind,
  TslHookInput,
} from "#/types.ts";

import type { CompiledMaterialShaders, compileMaterialShaders } from "./material-shaders.ts";
import { computeMaterialHooksKey } from "./material-tsl-aliases.ts";
import { currentTimestampMs } from "./renderer-runtime-state.ts";
import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import type { VertexLayoutSchema } from "./vertex-layout.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions, GlParallelCompileExt, GlTimerQueryExt } from "./webgl2-acquire.ts";
import { bindAttribBuffer } from "./webgl2-alloc.ts";
import { GL_NULL } from "./webgl2-textures.ts";

export type { GlExtensions } from "./webgl2-acquire.ts";
export {
  deleteGlResourceHandles,
  resolveGlRawTexture,
  syncDirtyGlHandleData,
  uploadGlTextureRegion,
} from "./webgl2-tex-region.ts";
export { createWhiteGlTex, uploadSingleGlTex } from "./webgl2-textures.ts";

/** @hime5 effect-three.renderer.webgl2-prog.fs-tri */
const FULLSCREEN_TRI_POSITIONS = new Float32Array([
  NEG_ONE,
  NEG_ONE,
  THREE,
  NEG_ONE,
  NEG_ONE,
  THREE,
]);

/** @hime5 effect-three.renderer.webgl2-prog.max-polls */
const MAX_PARALLEL_POLLS = 200;

/** @hime5 effect-three.renderer.webgl2-prog.nanos-per-ms */
const NANOS_PER_MS = 1_000_000;

/** @hime5 effect-three.renderer.webgl2-prog.prog-entry */
export interface GlMaterialProgramEntry {
  readonly program: WebGLProgram;
  readonly userUniforms: CompiledMaterialShaders["userUniforms"];
  readonly userTextures: CompiledMaterialShaders["userTextures"];
  readonly onObjectUpdates: CompiledMaterialShaders["onObjectUpdates"];
}

/** @hime5 effect-three.renderer.webgl2-prog.mat-req */
export interface GlMaterialProgramReq {
  readonly material: MaterialDescriptor;
  readonly toneMapping: ToneMappingKind;
  readonly layout: VertexLayoutSchema;
  readonly mrtAttachmentCount: number;
  readonly sceneFogNode?: TslHookInput;
  readonly hasInstanceMatrix?: boolean;
  readonly hasShadowMap?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly customShadowNode?: TslHookInput;
}

/** @hime5 effect-three.renderer.webgl2-prog.pending-prog */
export interface PendingGlProgram {
  readonly program: WebGLProgram;
  readonly vert: WebGLShader;
  readonly frag: WebGLShader;
  readonly compiled: CompiledMaterialShaders;
}

/** @hime5 effect-three.renderer.webgl2-prog.pending-timer */
export interface PendingGlTimerQuery {
  readonly query: WebGLQuery;
  readonly passIndex: number;
}

/** @hime5 effect-three.renderer.webgl2-prog.timer-host */
export interface GlTimerHost {
  readonly gl: WebGL2RenderingContext;
  readonly state: RendererRuntimeState;
  readonly timerQuery: Option.Option<GlTimerQueryExt>;
  readonly pushTimer: (item: PendingGlTimerQuery) => void;
  readonly drainTimers: () => readonly PendingGlTimerQuery[];
}

/** @hime5 effect-three.renderer.webgl2-prog.tracked-tex */
export interface TrackedGlTexEntry {
  readonly texture: WebGLTexture;
  readonly immutable: boolean;
  readonly getVersion: () => number;
  readonly setVersion: (next: number) => void;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly id: string;
}

const compileSingleGlShader = (
  gl: WebGL2RenderingContext,
  stage: number,
  source: string,
): Option.Option<WebGLShader> => {
  const shader = gl.createShader(stage);
  if (Predicate.isNull(shader)) {
    return Option.none();
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
    gl.deleteShader(shader);
    return Option.none();
  }
  return Option.some(shader);
};

const linkCompiledShaders = (
  gl: WebGL2RenderingContext,
  vert: WebGLShader,
  frag: WebGLShader,
): Option.Option<WebGLProgram> => {
  const program = gl.createProgram();
  if (Predicate.isNull(program)) {
    return Option.none();
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    gl.deleteProgram(program);
    return Option.none();
  }
  return Option.some(program);
};

export const linkGlProgram = (
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): Option.Option<WebGLProgram> => {
  const vert = compileSingleGlShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileSingleGlShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  let linked: Option.Option<WebGLProgram> = Option.none();
  if (Option.isSome(vert) && Option.isSome(frag)) {
    linked = linkCompiledShaders(gl, vert.value, frag.value);
  }
  if (Option.isSome(vert)) {
    gl.deleteShader(vert.value);
  }
  if (Option.isSome(frag)) {
    gl.deleteShader(frag.value);
  }
  return linked;
};

const cleanupAsyncInit = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    vert: WebGLShader | null;
    frag: WebGLShader | null;
    program: WebGLProgram | null;
  }>,
): void => {
  if (Predicate.isNotNull(spec.vert)) {
    gl.deleteShader(spec.vert);
  }
  if (Predicate.isNotNull(spec.frag)) {
    gl.deleteShader(spec.frag);
  }
  if (Predicate.isNotNull(spec.program)) {
    gl.deleteProgram(spec.program);
  }
};

const launchAsyncLink = (gl: WebGL2RenderingContext, spec: PendingGlProgram): PendingGlProgram => {
  gl.shaderSource(spec.vert, spec.compiled.vertexGlsl);
  gl.compileShader(spec.vert);
  gl.shaderSource(spec.frag, spec.compiled.fragmentGlsl);
  gl.compileShader(spec.frag);
  gl.attachShader(spec.program, spec.vert);
  gl.attachShader(spec.program, spec.frag);
  gl.linkProgram(spec.program);
  return spec;
};

const startParallelGlProgram = (
  gl: WebGL2RenderingContext,
  compiled: CompiledMaterialShaders,
): Option.Option<PendingGlProgram> => {
  const vert = gl.createShader(gl.VERTEX_SHADER);
  const frag = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (Predicate.isNull(vert) || Predicate.isNull(frag) || Predicate.isNull(program)) {
    cleanupAsyncInit(gl, { vert, frag, program });
    return Option.none();
  }
  return Option.some(launchAsyncLink(gl, { program, vert, frag, compiled }));
};

const buildParallelPollEffect = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    pending: PendingGlProgram;
    ext: GlParallelCompileExt;
    onReady: (entry: GlMaterialProgramEntry) => void;
  }>,
): Effect.Effect<void> =>
  Effect.gen(function* pollCompile() {
    for (let step = ZERO; step < MAX_PARALLEL_POLLS; step += ONE) {
      if (gl.getProgramParameter(spec.pending.program, spec.ext.COMPLETION_STATUS_KHR) !== false) {
        break;
      }
      yield* Effect.yieldNow;
    }
    gl.deleteShader(spec.pending.vert);
    gl.deleteShader(spec.pending.frag);
    if (gl.getProgramParameter(spec.pending.program, gl.LINK_STATUS) === true) {
      spec.onReady({
        program: spec.pending.program,
        userUniforms: spec.pending.compiled.userUniforms,
        userTextures: spec.pending.compiled.userTextures,
        onObjectUpdates: spec.pending.compiled.onObjectUpdates,
      });
      return;
    }
    gl.deleteProgram(spec.pending.program);
  });

export const tryStartParallelGlPrewarm = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    key: string;
    compiled: CompiledMaterialShaders;
    extensions?: GlExtensions | undefined;
    prewarm?:
      | Readonly<{
          isPrewarming: () => boolean;
          isPending: (key: string) => boolean;
          registerPending: (key: string, eff: Effect.Effect<void>) => void;
        }>
      | undefined;
    onReady: (entry: GlMaterialProgramEntry) => void;
  }>,
): boolean => {
  if (
    Predicate.isUndefined(spec.prewarm) ||
    !spec.prewarm.isPrewarming() ||
    Predicate.isUndefined(spec.extensions) ||
    Option.isNone(spec.extensions.parallelCompile)
  ) {
    return false;
  }
  if (spec.prewarm.isPending(spec.key)) {
    return true;
  }
  const started = startParallelGlProgram(gl, spec.compiled);
  if (Option.isNone(started)) {
    return false;
  }
  spec.prewarm.registerPending(
    spec.key,
    buildParallelPollEffect(gl, {
      pending: started.value,
      ext: spec.extensions.parallelCompile.value,
      onReady: spec.onReady,
    }),
  );
  return true;
};

export const buildGlMatShaderSpec = (
  req: GlMaterialProgramReq,
): Parameters<typeof compileMaterialShaders>[0] => {
  let base: Parameters<typeof compileMaterialShaders>[0] = {
    material: req.material,
    toneMapping: req.toneMapping,
    vertexLayout: req.layout,
    mrtAttachmentCount: req.mrtAttachmentCount,
    coordinateSystem: "webgl2",
    hasInstanceMatrix: req.hasInstanceMatrix === true,
    hasShadowMap: req.hasShadowMap === true,
    fullscreenQuad: req.fullscreenQuad === true,
  };
  if (Predicate.isNotUndefined(req.sceneFogNode)) {
    base = { ...base, sceneFogNode: req.sceneFogNode };
  }
  if (Predicate.isNotUndefined(req.customShadowNode)) {
    base = { ...base, customShadowNode: req.customShadowNode };
  }
  return base;
};

export const glMaterialProgramKey = (req: GlMaterialProgramReq): string =>
  `${req.material.kind}:${req.toneMapping}:${String(req.mrtAttachmentCount)}:${req.layout.key}:${String(req.material.toneMapped)}:${String(req.material.premultipliedAlpha)}:${String(req.material.fog)}:${String(req.hasInstanceMatrix === true)}:${String(req.hasShadowMap === true)}:${String(req.fullscreenQuad === true)}:${String(Predicate.isNotUndefined(req.customShadowNode))}:${computeMaterialHooksKey(req.material)}`;

export const glShadowProgramKey = (
  material: MaterialDescriptor,
  layout: VertexLayoutSchema,
  hasInstanceMatrix: boolean,
): string =>
  `shadow:${layout.key}:${String(hasInstanceMatrix)}:${computeMaterialHooksKey(material)}`;

export const serializeGlPassParams = (params: Readonly<Record<string, number>>): string => {
  const keys = EffArray.sort(EffRecord.keys(params), Order.String);
  const parts: string[] = [];
  for (const key of keys) {
    const val = EffRecord.get(params, key);
    if (Option.isSome(val)) {
      parts.push(`${key}=${String(val.value)}`);
    }
  }
  return EffArray.join(parts, ",");
};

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

export const makeTrackedGlTex = (
  spec: Readonly<{
    texture: WebGLTexture;
    immutable: boolean;
    version: number;
    width: number;
    height: number;
    depth: number;
    format: TextureFormat;
    id: string;
  }>,
): TrackedGlTexEntry => {
  let ver = spec.version;
  return {
    texture: spec.texture,
    immutable: spec.immutable,
    getVersion: (): number => ver,
    setVersion: (next: number): void => {
      ver = next;
    },
    width: spec.width,
    height: spec.height,
    depth: spec.depth,
    format: spec.format,
    id: spec.id,
  };
};

export const buildFullscreenVao = (
  gl: WebGL2RenderingContext,
): Option.Option<Readonly<{ vao: WebGLVertexArrayObject; buf: WebGLBuffer }>> => {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  if (Predicate.isNull(vao) || Predicate.isNull(buf)) {
    return Option.none();
  }
  gl.bindVertexArray(vao);
  bindAttribBuffer(gl, { location: ZERO, size: TWO, data: FULLSCREEN_TRI_POSITIONS, buffer: buf });
  gl.bindVertexArray(GL_NULL);
  return Option.some({ vao, buf });
};

export const clearTextureUpdateFlags = (handle: TextureHandleLike): void => {
  if ("clearLayerUpdates" in handle && Predicate.isFunction(handle.clearLayerUpdates)) {
    handle.clearLayerUpdates();
  }
  if ("triggerUpdate" in handle && Predicate.isFunction(handle.triggerUpdate)) {
    handle.triggerUpdate();
    return;
  }
  handle.needsUpdate = false;
  if ("onUpdate" in handle && Predicate.isFunction(handle.onUpdate)) {
    handle.onUpdate();
  }
};

export const needsTexRecreate = (handle: TextureHandleLike, cached: TrackedGlTexEntry): boolean =>
  handle.width !== cached.width ||
  handle.height !== cached.height ||
  handle.depth !== cached.depth ||
  handle.format !== cached.format;
