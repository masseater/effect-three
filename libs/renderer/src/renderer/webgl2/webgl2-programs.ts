import { NO_ITEMS, STEP } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option, Order, Predicate, Record as EffRecord } from "effect";

import { toneKey } from "#/output-color/index.ts";
import type { TslHookInput } from "#/renderer/contract.ts";
import { shadingVariantKey } from "#/renderer/lighting/index.ts";
import type {
  CompiledMaterialShaders,
  compileMaterialShaders,
} from "#/renderer/material-program/index.ts";
import { computeMaterialHooksKey, outputPlanKey } from "#/renderer/material-program/index.ts";
import type { VertexLayoutSchema } from "#/renderer/scene-input/index.ts";
import { serializeCustomLightNodesKey, serializeLightLayout } from "#/renderer/shadow/index.ts";
import type { CustomLightNodeEntry } from "#/renderer/shadow/index.ts";
import type {
  MaterialDescriptor,
  TextureFormat,
  TextureHandleLike,
  ToneMappingKind,
} from "#/types.ts";

import type { GlExtensions, GlParallelCompileExt } from "./webgl2-acquire.ts";

export {
  borrowGlTexture,
  createWhiteGlTex,
  deleteGlResourceHandles,
  resolveGlRawTexture,
  syncDirtyGlHandleData,
  uploadGlTextureRegion,
  uploadSingleGlTex,
} from "./textures/index.ts";
export type { BufferGeometry } from "#/renderer/contract.ts";
export type { GlExtensions } from "./webgl2-acquire.ts";

/** @hime5 effect-three.renderer.webgl2-prog.max-polls */
const MAX_PARALLEL_POLLS = 200;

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
  readonly outputs: NonNullable<Parameters<typeof compileMaterialShaders>[0]["outputs"]>;
  readonly sceneFogNode?: TslHookInput;
  readonly hasInstanceMatrix?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly lightLayout?: Parameters<typeof compileMaterialShaders>[0]["lightLayout"];
  readonly lightShadowNodes?: readonly CustomLightNodeEntry[];
  readonly customLightNodes?: readonly CustomLightNodeEntry[];
}

/** @hime5 effect-three.renderer.webgl2-prog.pending-prog */
export interface PendingGlProgram {
  readonly program: WebGLProgram;
  readonly vert: WebGLShader;
  readonly frag: WebGLShader;
  readonly compiled: CompiledMaterialShaders;
}

/** @hime5 effect-three.renderer.webgl2-prog.tracked-tex */
export interface TrackedGlTexEntry {
  readonly texture: WebGLTexture;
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

const buildParallelPollEffect = Effect.fn(function* buildParallelPollEffect(
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    pending: PendingGlProgram;
    ext: GlParallelCompileExt;
    onReady: (entry: GlMaterialProgramEntry) => void;
  }>,
): Effect.fn.Return<void> {
  for (let step = 0; step < MAX_PARALLEL_POLLS; step += STEP) {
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
    outputs: req.outputs,
    coordinateSystem: "webgl2",
    hasInstanceMatrix: req.hasInstanceMatrix === true,
    fullscreenQuad: req.fullscreenQuad === true,
  };
  if (Predicate.isNotUndefined(req.sceneFogNode)) {
    base = { ...base, sceneFogNode: req.sceneFogNode };
  }
  if (Predicate.isNotUndefined(req.lightLayout)) {
    base = { ...base, lightLayout: req.lightLayout };
  }
  if (Predicate.isNotUndefined(req.lightShadowNodes)) {
    base = { ...base, lightShadowNodes: req.lightShadowNodes };
  }
  if (Predicate.isNotUndefined(req.customLightNodes) && req.customLightNodes.length > NO_ITEMS) {
    base = { ...base, customLightNodes: req.customLightNodes };
  }
  return base;
};

export const glMaterialProgramKey = (req: GlMaterialProgramReq): string =>
  `${shadingVariantKey(req.material)}:${toneKey(req.toneMapping)}:${outputPlanKey(req.outputs)}:${req.layout.key}:${String(req.material.toneMapped)}:${String(req.material.premultipliedAlpha)}:${String(req.material.fog)}:${String(req.hasInstanceMatrix === true)}:${String(req.fullscreenQuad === true)}:${serializeLightLayout(req.lightLayout)}:${serializeCustomLightNodesKey(req.lightShadowNodes)}:${serializeCustomLightNodesKey(req.customLightNodes)}:${computeMaterialHooksKey(req.material, req.sceneFogNode)}`;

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

export const makeTrackedGlTex = (
  spec: Readonly<{
    texture: WebGLTexture;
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
