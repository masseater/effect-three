import {
  CUBE_FACES,
  LAST_OFFSET,
  NOTHING,
  NO_ITEMS,
  STEP,
  TRIANGLE_CORNERS,
  VEC4_SIZE,
  X_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import { countEnabledPasses } from "#/postprocessing/index.ts";
import {
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
} from "#/renderer/frame-state/index.ts";
import { clampPixelRegion } from "#/renderer/scene-collect/index.ts";
import type { PixelReadRegion, SceneRenderInput } from "#/renderer/scene-input/index.ts";
import {
  isFloatTextureFormat,
  resolveGlDepthFunc,
  resolveGlFilterMode,
} from "#/renderer/targets/index.ts";
import type {
  MrtAttachmentSpec,
  PostPassDescriptor,
  RenderTargetHandle,
  TextureFormat,
} from "#/types.ts";

import { resolveGlDepthAttachment, resolveGlTextureFormat } from "./textures/index.ts";

/** @hime5 effect-three.renderer.webgl2-fbo.gl-null */
const GL_FBO_NULL = Option.getOrNull(Option.none());

/** @hime5 effect-three.renderer.webgl2-fbo.fbo-target */
export interface GlOffscreenTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly colorTexture: WebGLTexture;
  readonly depthBuffer: Option.Option<WebGLRenderbuffer>;
}

/** @hime5 effect-three.renderer.webgl2-fbo.post-targets */
export interface GlPostTargets {
  readonly width: number;
  readonly height: number;
  readonly scene: GlOffscreenTarget;
  readonly ping: GlOffscreenTarget;
}

/** @hime5 effect-three.renderer.webgl2-fbo.custom-rt */
export interface GlCustomRenderTarget {
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly framebuffer: WebGLFramebuffer;
  readonly colorTextures: readonly WebGLTexture[];
  readonly depthTexture: Option.Option<WebGLTexture>;
  readonly drawBuffers: readonly number[];
  readonly attachments: readonly MrtAttachmentSpec[];
  readonly texIdEntries: readonly (readonly [string, WebGLTexture])[];
}

/** @hime5 effect-three.renderer.webgl2-fbo.post-host */
export interface GlPostChainHost {
  readonly gl: WebGL2RenderingContext;
  readonly getPostProgram: (pass: PostPassDescriptor) => Option.Option<WebGLProgram>;
  readonly getFullscreenVao: () => Option.Option<WebGLVertexArrayObject>;
  readonly getSize: () => Readonly<{ width: number; height: number }>;
}

/** @hime5 effect-three.renderer.webgl2-fbo.depth-descriptor */
type DepthDescriptor = Option.Option.Value<RenderTargetHandle["depthTexture"]>;

const configureRtTex = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  { target, filter }: Readonly<{ target: number; filter: number }>,
): void => {
  gl.bindTexture(target, tex);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
};

const configureRtTex2D = (gl: WebGL2RenderingContext, tex: WebGLTexture, filter: number): void => {
  configureRtTex(gl, tex, { target: gl.TEXTURE_2D, filter });
};

const depthTextureTargets = (
  gl: WebGL2RenderingContext,
  { depth }: DepthDescriptor,
): Readonly<{ target: number; faces: readonly number[] }> => {
  if (depth === CUBE_FACES) {
    const faces = EffArray.makeBy(CUBE_FACES, (face) => gl.TEXTURE_CUBE_MAP_POSITIVE_X + face);
    return { target: gl.TEXTURE_CUBE_MAP, faces };
  }
  return { target: gl.TEXTURE_2D, faces: [gl.TEXTURE_2D] };
};

/** @hime5 effect-three.renderer.webgl2-fbo.offscreen-spec */
interface OffscreenSpec {
  readonly width: number;
  readonly height: number;
  readonly depthFormat: Option.Option<TextureFormat>;
}

const attachDepthRb = (
  gl: WebGL2RenderingContext,
  spec: OffscreenSpec,
): Option.Option<WebGLRenderbuffer> => {
  const made = spec.depthFormat.pipe(
    Option.flatMap((format) =>
      Option.fromNullOr(gl.createRenderbuffer()).pipe(
        Option.map((buffer) => [format, buffer] as const),
      ),
    ),
  );
  if (Option.isSome(made)) {
    const [format, buffer] = made.value;
    const { internalFormat } = resolveGlTextureFormat(gl, format);
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, internalFormat, spec.width, spec.height);
    const slot = resolveGlDepthAttachment(gl, format);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
  }
  return made.pipe(Option.map(([, buffer]) => buffer));
};

const initOffscreenFbo = (
  gl: WebGL2RenderingContext,
  framebuffer: WebGLFramebuffer,
  spec: OffscreenSpec & Readonly<{ colorTexture: WebGLTexture }>,
): Option.Option<WebGLRenderbuffer> => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    spec.colorTexture,
    NOTHING,
  );
  const depthBuffer = attachDepthRb(gl, spec);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_FBO_NULL);
  return depthBuffer;
};

const buildOffscreenTarget = (
  gl: WebGL2RenderingContext,
  spec: OffscreenSpec,
): Option.Option<GlOffscreenTarget> => {
  const framebuffer = gl.createFramebuffer();
  const colorTexture = gl.createTexture();
  if (Predicate.isNull(framebuffer) || Predicate.isNull(colorTexture)) {
    return Option.none();
  }
  configureRtTex2D(gl, colorTexture, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    NOTHING,
    gl.RGBA8,
    spec.width,
    spec.height,
    NOTHING,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    GL_FBO_NULL,
  );
  return Option.some({
    framebuffer,
    colorTexture,
    depthBuffer: initOffscreenFbo(gl, framebuffer, { ...spec, colorTexture }),
  });
};

export const deleteOffscreenTarget = (
  gl: WebGL2RenderingContext,
  target: GlOffscreenTarget,
): void => {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.colorTexture);
  if (Option.isSome(target.depthBuffer)) {
    gl.deleteRenderbuffer(target.depthBuffer.value);
  }
};

export const allocPostPair = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ width: number; height: number; depthFormat: TextureFormat }>,
): Option.Option<GlPostTargets> => {
  const { width, height, depthFormat } = spec;
  const scene = buildOffscreenTarget(gl, {
    width,
    height,
    depthFormat: Option.some(depthFormat),
  });
  if (Option.isNone(scene)) {
    return Option.none();
  }
  const ping = buildOffscreenTarget(gl, { width, height, depthFormat: Option.none() });
  if (Option.isNone(ping)) {
    deleteOffscreenTarget(gl, scene.value);
    return Option.none();
  }
  return Option.some({ width, height, scene: scene.value, ping: ping.value });
};

const resolveSlotFilter = (gl: WebGL2RenderingContext, att: MrtAttachmentSpec): number => {
  if (att.format === "rgba32float" || att.format === "rg32float") {
    return gl.NEAREST;
  }
  return resolveGlFilterMode(gl, att.filter ?? "linear");
};

const attachRtColorSlot = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ att: MrtAttachmentSpec; slot: number; width: number; height: number }>,
): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  const fmt = resolveGlTextureFormat(gl, spec.att.format);
  configureRtTex2D(gl, tex, resolveSlotFilter(gl, spec.att));
  gl.texImage2D(
    gl.TEXTURE_2D,
    NOTHING,
    fmt.internalFormat,
    spec.width,
    spec.height,
    NOTHING,
    fmt.format,
    fmt.type,
    GL_FBO_NULL,
  );
  gl.framebufferTexture2D(gl.FRAMEBUFFER, spec.slot, gl.TEXTURE_2D, tex, NOTHING);
  return Option.some(tex);
};

const depthCompareFilter = (gl: WebGL2RenderingContext, depthDesc: DepthDescriptor): number => {
  if (depthDesc.magFilter === "nearest") {
    return gl.NEAREST;
  }
  return gl.LINEAR;
};

const applyRtDepthParams = (
  gl: WebGL2RenderingContext,
  dTex: WebGLTexture,
  depthDesc: DepthDescriptor,
): void => {
  const { target } = depthTextureTargets(gl, depthDesc);
  if (Option.isNone(depthDesc.compareFunction)) {
    configureRtTex(gl, dTex, { target, filter: gl.NEAREST });
    return;
  }
  configureRtTex(gl, dTex, { target, filter: depthCompareFilter(gl, depthDesc) });
  gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(
    target,
    gl.TEXTURE_COMPARE_FUNC,
    resolveGlDepthFunc(gl, depthDesc.compareFunction.value),
  );
};

const allocateRtDepth = (
  gl: WebGL2RenderingContext,
  { width, height }: RenderTargetHandle,
  descriptor: DepthDescriptor,
): number => {
  const { internalFormat, format, type } = resolveGlTextureFormat(gl, descriptor.format);
  const { faces } = depthTextureTargets(gl, descriptor);
  for (const face of faces) {
    gl.texImage2D(face, NOTHING, internalFormat, width, height, NOTHING, format, type, GL_FBO_NULL);
  }
  return faces[X_OFFSET] ?? gl.TEXTURE_2D;
};

const attachRtDepthTex = (
  gl: WebGL2RenderingContext,
  rt: RenderTargetHandle,
): Option.Option<WebGLTexture> => {
  const made = rt.depthTexture.pipe(
    Option.flatMap((descriptor) =>
      Option.fromNullOr(gl.createTexture()).pipe(
        Option.map((texture) => [descriptor, texture] as const),
      ),
    ),
  );
  if (Option.isSome(made)) {
    const [descriptor, texture] = made.value;
    applyRtDepthParams(gl, texture, descriptor);
    const first = allocateRtDepth(gl, rt, descriptor);
    const slot = resolveGlDepthAttachment(gl, descriptor.format);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, first, texture, NOTHING);
  }
  return made.pipe(Option.map(([, texture]) => texture));
};

const buildRtDepthIdEntries = (
  rt: RenderTargetHandle,
  depthTexture: Option.Option<WebGLTexture>,
): readonly (readonly [string, WebGLTexture])[] => {
  if (Option.isNone(depthTexture)) {
    return [];
  }
  const out: (readonly [string, WebGLTexture])[] = [[`${rt.id}-depth`, depthTexture.value]];
  if (Option.isSome(rt.depthTexture) && rt.depthTexture.value.id !== `${rt.id}-depth`) {
    out.push([rt.depthTexture.value.id, depthTexture.value]);
  }
  return out;
};

const collectRtTexEntries = (
  rt: RenderTargetHandle,
  colorTextures: readonly WebGLTexture[],
  depthTexture: Option.Option<WebGLTexture>,
): readonly (readonly [string, WebGLTexture])[] => {
  const entries: (readonly [string, WebGLTexture])[] = [];
  if (Predicate.isNotUndefined(colorTextures[X_OFFSET])) {
    entries.push([rt.id, colorTextures[X_OFFSET]], [`${rt.id}-color`, colorTextures[X_OFFSET]]);
  }
  for (let idx = 0; idx < rt.attachments.length; idx += STEP) {
    const att = rt.attachments[idx];
    const tex = colorTextures[idx];
    if (Predicate.isNotUndefined(att) && Predicate.isNotUndefined(tex)) {
      entries.push([`${rt.id}-${att.name}`, tex]);
    }
  }
  return [...entries, ...buildRtDepthIdEntries(rt, depthTexture)];
};

const attachIndexedColor = (
  gl: WebGL2RenderingContext,
  rt: RenderTargetHandle,
  idx: number,
): Option.Option<Readonly<{ tex: WebGLTexture; slot: number }>> => {
  const att = rt.attachments[idx];
  if (Predicate.isUndefined(att)) {
    return Option.none();
  }
  const slot = gl.COLOR_ATTACHMENT0 + idx;
  return attachRtColorSlot(gl, { att, slot, width: rt.width, height: rt.height }).pipe(
    Option.map((tex) => ({ tex, slot })),
  );
};

const attachAllRtColors = (
  gl: WebGL2RenderingContext,
  rt: RenderTargetHandle,
): Readonly<{ colorTextures: readonly WebGLTexture[]; drawBuffers: readonly number[] }> => {
  const colorTextures: WebGLTexture[] = [];
  const drawBuffers: number[] = [];
  for (let idx = 0; idx < rt.attachments.length; idx += STEP) {
    const attached = attachIndexedColor(gl, rt, idx);
    if (Option.isSome(attached)) {
      colorTextures.push(attached.value.tex);
      drawBuffers.push(attached.value.slot);
    }
  }
  return { colorTextures, drawBuffers };
};

const bindRtDrawBuffers = (gl: WebGL2RenderingContext, drawBuffers: readonly number[]): void => {
  if (drawBuffers.length > NO_ITEMS) {
    gl.drawBuffers(drawBuffers);
    return;
  }
  gl.drawBuffers([gl.NONE]);
};

export const buildCustomGlRt = (
  gl: WebGL2RenderingContext,
  rt: RenderTargetHandle,
): Option.Option<GlCustomRenderTarget> => {
  const framebuffer = gl.createFramebuffer();
  if (Predicate.isNull(framebuffer)) {
    return Option.none();
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  const { colorTextures, drawBuffers } = attachAllRtColors(gl, rt);
  const depthTexture = attachRtDepthTex(gl, rt);
  bindRtDrawBuffers(gl, drawBuffers);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_FBO_NULL);
  return Option.some({
    version: rt.version,
    width: rt.width,
    height: rt.height,
    framebuffer,
    colorTextures,
    depthTexture,
    drawBuffers,
    attachments: [...rt.attachments],
    texIdEntries: collectRtTexEntries(rt, colorTextures, depthTexture),
  });
};

export const deleteCustomGlRt = (gl: WebGL2RenderingContext, rt: GlCustomRenderTarget): void => {
  gl.deleteFramebuffer(rt.framebuffer);
  for (const tex of rt.colorTextures) {
    gl.deleteTexture(tex);
  }
  if (Option.isSome(rt.depthTexture)) {
    gl.deleteTexture(rt.depthTexture.value);
  }
};

const readGlPixelsFromFbo = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    fbo: WebGLFramebuffer | null;
    width: number;
    height: number;
    format: TextureFormat;
    region?: PixelReadRegion;
  }>,
): Uint8Array => {
  const { x: left, y: top, width, height } = clampPixelRegion(spec.width, spec.height, spec.region);
  const pixelCount = width * height;
  gl.bindFramebuffer(gl.FRAMEBUFFER, spec.fbo);
  if (isFloatTextureFormat(spec.format)) {
    const f32 = new Float32Array(pixelCount * VEC4_SIZE);
    gl.readPixels(left, top, width, height, gl.RGBA, gl.FLOAT, f32);
    return packRgbaFloatToFormatBytes(f32, pixelCount, spec.format);
  }
  const rgba = new Uint8Array(pixelCount * VEC4_SIZE);
  gl.readPixels(left, top, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  return packRgbaBytesToFormatBytes(rgba, pixelCount, spec.format);
};

export const readGlPixelsOptionalRegion = (
  gl: WebGL2RenderingContext,
  base: Readonly<{
    fbo: WebGLFramebuffer | null;
    width: number;
    height: number;
    format: TextureFormat;
  }>,
  region?: PixelReadRegion,
): Uint8Array => {
  if (Predicate.isNotUndefined(region)) {
    return readGlPixelsFromFbo(gl, { ...base, region });
  }
  return readGlPixelsFromFbo(gl, base);
};

const setupPostPassQuadState = (
  host: GlPostChainHost,
  io: Readonly<{ inputTex: WebGLTexture; targetFbo: WebGLFramebuffer | null }>,
): void => {
  const size = host.getSize();
  host.gl.bindFramebuffer(host.gl.FRAMEBUFFER, io.targetFbo);
  host.gl.disable(host.gl.SCISSOR_TEST);
  host.gl.viewport(NOTHING, NOTHING, size.width, size.height);
  host.gl.disable(host.gl.DEPTH_TEST);
  host.gl.disable(host.gl.CULL_FACE);
  host.gl.disable(host.gl.BLEND);
  host.gl.activeTexture(host.gl.TEXTURE0);
  host.gl.bindTexture(host.gl.TEXTURE_2D, io.inputTex);
};

const bindPostPassQuadUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  strength: number,
): void => {
  gl.useProgram(program);
  const texLoc = gl.getUniformLocation(program, "pass_tex");
  if (Predicate.isNotNull(texLoc)) {
    gl.uniform1i(texLoc, NOTHING);
  }
  const strLoc = gl.getUniformLocation(program, "pass_strength");
  if (Predicate.isNotNull(strLoc)) {
    gl.uniform1f(strLoc, strength);
  }
};

const runPostPassQuad = (
  host: GlPostChainHost,
  pass: PostPassDescriptor,
  io: Readonly<{ inputTex: WebGLTexture; targetFbo: WebGLFramebuffer | null }>,
): void => {
  const prog = host.getPostProgram(pass);
  const fsVao = host.getFullscreenVao();
  if (Option.isNone(prog) || Option.isNone(fsVao)) {
    return;
  }
  setupPostPassQuadState(host, io);
  bindPostPassQuadUniforms(host.gl, prog.value, pass.strength);
  host.gl.bindVertexArray(fsVao.value);
  host.gl.drawArrays(host.gl.TRIANGLES, NOTHING, TRIANGLE_CORNERS);
  host.gl.bindVertexArray(GL_FBO_NULL);
};

const pickPingPong = (
  targets: GlPostTargets,
  isLast: boolean,
  writePing: boolean,
): Readonly<{ fbo: WebGLFramebuffer | null; nextTex: WebGLTexture }> => {
  if (isLast) {
    return { fbo: GL_FBO_NULL, nextTex: targets.scene.colorTexture };
  }
  if (writePing) {
    return { fbo: targets.ping.framebuffer, nextTex: targets.ping.colorTexture };
  }
  return { fbo: targets.scene.framebuffer, nextTex: targets.scene.colorTexture };
};

export const runGlPostChain = (
  host: GlPostChainHost,
  passes: readonly PostPassDescriptor[],
  targets: GlPostTargets,
): void => {
  let readTex = targets.scene.colorTexture;
  let writePing = true;
  for (let idx = 0; idx < passes.length; idx += STEP) {
    const pass = passes[idx];
    if (Predicate.isNotUndefined(pass)) {
      const step = pickPingPong(targets, idx === passes.length - LAST_OFFSET, writePing);
      runPostPassQuad(host, pass, { inputTex: readTex, targetFbo: step.fbo });
      readTex = step.nextTex;
      writePing = !writePing;
    }
  }
};

export const collectEnabledPasses = (input: SceneRenderInput): readonly PostPassDescriptor[] => {
  if (
    Predicate.isUndefined(input.postPipeline) ||
    countEnabledPasses(input.postPipeline) === NOTHING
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
