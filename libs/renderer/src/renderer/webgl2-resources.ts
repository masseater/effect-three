import { NEG_ONE, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Order, Predicate, Record as EffRecord } from "effect";

import { compileFullscreenVertexGlsl, compilePassGlsl } from "#/postprocessing/index.ts";
import type {
  BufferGeometry,
  MaterialDescriptor,
  PostPassDescriptor,
  TextureDescriptor,
  ToneMappingKind,
} from "#/types.ts";

import { compileMaterialShaders } from "./material-shaders.ts";
import { extractGeometryData } from "./scene-utils.ts";
import { GL_NULL, createWhiteGlTex, uploadSingleGlTex } from "./webgl2-state.ts";

/** @hime5 effect-three.renderer.webgl2-res.fs-tri */
const FULLSCREEN_TRI_POSITIONS = new Float32Array([
  NEG_ONE,
  NEG_ONE,
  THREE,
  NEG_ONE,
  NEG_ONE,
  THREE,
]);

/** @hime5 effect-three.renderer.webgl2-res.vao-entry */
interface GlVaoEntry {
  readonly vao: WebGLVertexArrayObject;
  readonly indexCount: number;
}

/** @hime5 effect-three.renderer.webgl2-res.fbo-target */
interface GlOffscreenTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly colorTexture: WebGLTexture;
  readonly depthBuffer: Option.Option<WebGLRenderbuffer>;
}

/** @hime5 effect-three.renderer.webgl2-res.post-targets */
export interface GlPostTargets {
  readonly width: number;
  readonly height: number;
  readonly scene: GlOffscreenTarget;
  readonly ping: GlOffscreenTarget;
}

/** @hime5 effect-three.renderer.webgl2-res.tracker */
export interface WebGl2ResourceTracker {
  readonly getMaterialProgram: (
    material: MaterialDescriptor,
    toneMapping: ToneMappingKind,
  ) => Option.Option<WebGLProgram>;
  readonly getPostProgram: (pass: PostPassDescriptor) => Option.Option<WebGLProgram>;
  readonly getGeometryVao: (geometry: BufferGeometry) => Option.Option<GlVaoEntry>;
  readonly getTexture: (descriptor: TextureDescriptor) => Option.Option<WebGLTexture>;
  readonly getWhiteTexture: () => Option.Option<WebGLTexture>;
  readonly getFullscreenVao: () => Option.Option<WebGLVertexArrayObject>;
  readonly ensurePostTargets: (width: number, height: number) => Option.Option<GlPostTargets>;
  readonly dispose: () => void;
}

const compileGlShader = (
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

const deleteShaderPair = (
  gl: WebGL2RenderingContext,
  shaders: readonly [WebGLShader, WebGLShader],
): void => {
  gl.deleteShader(shaders[ZERO]);
  gl.deleteShader(shaders[ONE]);
};

const verifyLinkedProgram = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): Option.Option<WebGLProgram> => {
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    gl.deleteProgram(program);
    return Option.none();
  }
  return Option.some(program);
};

const attachAndLink = (
  gl: WebGL2RenderingContext,
  shaders: readonly [WebGLShader, WebGLShader],
): Option.Option<WebGLProgram> => {
  const program = gl.createProgram();
  if (Predicate.isNull(program)) {
    deleteShaderPair(gl, shaders);
    return Option.none();
  }
  gl.attachShader(program, shaders[ZERO]);
  gl.attachShader(program, shaders[ONE]);
  gl.linkProgram(program);
  deleteShaderPair(gl, shaders);
  return verifyLinkedProgram(gl, program);
};

const deleteShaderOpt = (gl: WebGL2RenderingContext, shader: Option.Option<WebGLShader>): void => {
  if (Option.isSome(shader)) {
    gl.deleteShader(shader.value);
  }
};

const linkGlProgram = (
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): Option.Option<WebGLProgram> => {
  const vert = compileGlShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileGlShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (Option.isNone(vert) || Option.isNone(frag)) {
    deleteShaderOpt(gl, vert);
    deleteShaderOpt(gl, frag);
    return Option.none();
  }
  return attachAndLink(gl, [vert.value, frag.value]);
};

const bindAttribBuffer = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ location: number; size: number; data: Float32Array; buffer: WebGLBuffer }>,
): void => {
  gl.bindBuffer(gl.ARRAY_BUFFER, spec.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, spec.data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(spec.location);
  gl.vertexAttribPointer(spec.location, spec.size, gl.FLOAT, false, ZERO, ZERO);
};

const attachOffscreenDepth = (
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): Option.Option<WebGLRenderbuffer> => {
  const rb = gl.createRenderbuffer();
  if (Predicate.isNull(rb)) {
    return Option.none();
  }
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  return Option.some(rb);
};

const allocColorAttachment = (
  gl: WebGL2RenderingContext,
  colorTexture: WebGLTexture,
  size: Readonly<{ width: number; height: number }>,
): void => {
  gl.bindTexture(gl.TEXTURE_2D, colorTexture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    ZERO,
    gl.RGBA8,
    size.width,
    size.height,
    ZERO,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    GL_NULL,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
};

const optionalDepth = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ width: number; height: number; withDepth: boolean }>,
): Option.Option<WebGLRenderbuffer> => {
  if (spec.withDepth) {
    return attachOffscreenDepth(gl, spec.width, spec.height);
  }
  return Option.none();
};

const buildOffscreenTarget = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ width: number; height: number; withDepth: boolean }>,
): Option.Option<GlOffscreenTarget> => {
  const framebuffer = gl.createFramebuffer();
  const colorTexture = gl.createTexture();
  if (Predicate.isNull(framebuffer) || Predicate.isNull(colorTexture)) {
    return Option.none();
  }
  allocColorAttachment(gl, colorTexture, spec);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTexture, ZERO);
  const depthBuffer = optionalDepth(gl, spec);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
  return Option.some({ framebuffer, colorTexture, depthBuffer });
};

const allocQuadBuffers = (
  gl: WebGL2RenderingContext,
): Option.Option<readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer]> => {
  const b0 = gl.createBuffer();
  const b1 = gl.createBuffer();
  const b2 = gl.createBuffer();
  const b3 = gl.createBuffer();
  if (
    Predicate.isNull(b0) ||
    Predicate.isNull(b1) ||
    Predicate.isNull(b2) ||
    Predicate.isNull(b3)
  ) {
    return Option.none();
  }
  return Option.some([b0, b1, b2, b3]);
};

const populateVao = (
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject,
  spec: Readonly<{
    buffers: readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer];
    data: ReturnType<typeof extractGeometryData>;
  }>,
): void => {
  const [posBuf, normBuf, uvBuf, idxBuf] = spec.buffers;
  gl.bindVertexArray(vao);
  bindAttribBuffer(gl, { location: ZERO, size: THREE, data: spec.data.positions, buffer: posBuf });
  bindAttribBuffer(gl, { location: ONE, size: THREE, data: spec.data.normals, buffer: normBuf });
  bindAttribBuffer(gl, { location: TWO, size: TWO, data: spec.data.uvs, buffer: uvBuf });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, spec.data.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(GL_NULL);
};

const uploadVaoBuffers = (
  gl: WebGL2RenderingContext,
  geometry: BufferGeometry,
): Option.Option<Readonly<{ entry: GlVaoEntry; buffers: readonly WebGLBuffer[] }>> => {
  const vao = gl.createVertexArray();
  const bufs = allocQuadBuffers(gl);
  if (Predicate.isNull(vao) || Option.isNone(bufs)) {
    return Option.none();
  }
  const data = extractGeometryData(geometry);
  populateVao(gl, vao, { buffers: bufs.value, data });
  return Option.some({ entry: { vao, indexCount: data.indexCount }, buffers: bufs.value });
};

const createFsTriVao = (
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

const materialProgramKey = (material: MaterialDescriptor, toneMapping: ToneMappingKind): string => {
  const vHook = Option.getOrElse(material.hooks.vertexNode, () => "");
  const fHook = Option.getOrElse(material.hooks.fragmentNode, () => "");
  return `${material.kind}:${toneMapping}:${vHook}:${fHook}`;
};

const serializePassParams = (params: Readonly<Record<string, number>>): string => {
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

const postProgramKey = (pass: PostPassDescriptor): string =>
  `${pass.kind}:${String(pass.threshold)}:${String(pass.radius)}:${String(pass.strength)}:${serializePassParams(pass.parameters)}`;

const deleteAll = <TItem>(items: readonly TItem[], fn: (item: TItem) => void): void => {
  for (const item of items) {
    fn(item);
  }
};

const deleteOffscreenTarget = (gl: WebGL2RenderingContext, target: GlOffscreenTarget): void => {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.colorTexture);
  if (Option.isSome(target.depthBuffer)) {
    gl.deleteRenderbuffer(target.depthBuffer.value);
  }
};

const disposePostTargets = (gl: WebGL2RenderingContext, targets: GlPostTargets): void => {
  deleteOffscreenTarget(gl, targets.scene);
  deleteOffscreenTarget(gl, targets.ping);
};

const buildPostTargetPair = (
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): Option.Option<GlPostTargets> => {
  const scene = buildOffscreenTarget(gl, { width, height, withDepth: true });
  if (Option.isNone(scene)) {
    return Option.none();
  }
  const ping = buildOffscreenTarget(gl, { width, height, withDepth: false });
  if (Option.isNone(ping)) {
    deleteOffscreenTarget(gl, scene.value);
    return Option.none();
  }
  return Option.some({ width, height, scene: scene.value, ping: ping.value });
};

class GlResourcePool implements WebGl2ResourceTracker {
  readonly #gl: WebGL2RenderingContext;
  readonly #buffers: WebGLBuffer[] = [];
  readonly #vaos: WebGLVertexArrayObject[] = [];
  readonly #textures: WebGLTexture[] = [];
  readonly #programs: WebGLProgram[] = [];
  readonly #matProgs = new Map<string, WebGLProgram>();
  readonly #postProgs = new Map<string, WebGLProgram>();
  readonly #geoms = new WeakMap<BufferGeometry, GlVaoEntry>();
  readonly #texMap = new WeakMap<TextureDescriptor, WebGLTexture>();
  #whiteTex: Option.Option<WebGLTexture> = Option.none();
  #fsVao: Option.Option<WebGLVertexArrayObject> = Option.none();
  #postTargets: Option.Option<GlPostTargets> = Option.none();

  public constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
  }

  public getMaterialProgram(
    material: MaterialDescriptor,
    toneMapping: ToneMappingKind,
  ): Option.Option<WebGLProgram> {
    const key = materialProgramKey(material, toneMapping);
    const cached = this.#matProgs.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    const compiled = compileMaterialShaders({ material, toneMapping });
    const linked = linkGlProgram(this.#gl, compiled.vertexGlsl, compiled.fragmentGlsl);
    if (Option.isSome(linked)) {
      this.#programs.push(linked.value);
      this.#matProgs.set(key, linked.value);
    }
    return linked;
  }

  public getPostProgram(pass: PostPassDescriptor): Option.Option<WebGLProgram> {
    const key = postProgramKey(pass);
    const cached = this.#postProgs.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    const linked = linkGlProgram(this.#gl, compileFullscreenVertexGlsl(), compilePassGlsl(pass));
    if (Option.isSome(linked)) {
      this.#programs.push(linked.value);
      this.#postProgs.set(key, linked.value);
    }
    return linked;
  }

  public getGeometryVao(geometry: BufferGeometry): Option.Option<GlVaoEntry> {
    const cached = this.#geoms.get(geometry);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    const uploaded = uploadVaoBuffers(this.#gl, geometry);
    if (Option.isNone(uploaded)) {
      return Option.none();
    }
    this.#vaos.push(uploaded.value.entry.vao);
    this.#buffers.push(...uploaded.value.buffers);
    this.#geoms.set(geometry, uploaded.value.entry);
    return Option.some(uploaded.value.entry);
  }

  public getTexture(descriptor: TextureDescriptor): Option.Option<WebGLTexture> {
    const cached = this.#texMap.get(descriptor);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    const created = uploadSingleGlTex(this.#gl, descriptor);
    if (Option.isSome(created)) {
      this.#textures.push(created.value);
      this.#texMap.set(descriptor, created.value);
    }
    return created;
  }

  public getWhiteTexture(): Option.Option<WebGLTexture> {
    if (Option.isSome(this.#whiteTex)) {
      return this.#whiteTex;
    }
    const created = createWhiteGlTex(this.#gl);
    if (Option.isSome(created)) {
      this.#textures.push(created.value);
      this.#whiteTex = created;
    }
    return this.#whiteTex;
  }

  public getFullscreenVao(): Option.Option<WebGLVertexArrayObject> {
    if (Option.isSome(this.#fsVao)) {
      return this.#fsVao;
    }
    const created = createFsTriVao(this.#gl);
    if (Option.isSome(created)) {
      this.#vaos.push(created.value.vao);
      this.#buffers.push(created.value.buf);
      this.#fsVao = Option.some(created.value.vao);
    }
    return this.#fsVao;
  }

  public ensurePostTargets(width: number, height: number): Option.Option<GlPostTargets> {
    if (
      Option.isSome(this.#postTargets) &&
      this.#postTargets.value.width === width &&
      this.#postTargets.value.height === height
    ) {
      return this.#postTargets;
    }
    const created = buildPostTargetPair(this.#gl, width, height);
    if (Option.isNone(created)) {
      return Option.none();
    }
    if (Option.isSome(this.#postTargets)) {
      disposePostTargets(this.#gl, this.#postTargets.value);
    }
    this.#postTargets = created;
    return this.#postTargets;
  }

  public dispose(): void {
    const gl = this.#gl;
    deleteAll(this.#buffers, (buf) => {
      gl.deleteBuffer(buf);
    });
    deleteAll(this.#vaos, (vao) => {
      gl.deleteVertexArray(vao);
    });
    deleteAll(this.#textures, (tex) => {
      gl.deleteTexture(tex);
    });
    deleteAll(this.#programs, (prog) => {
      gl.deleteProgram(prog);
    });
    if (Option.isSome(this.#postTargets)) {
      disposePostTargets(gl, this.#postTargets.value);
      this.#postTargets = Option.none();
    }
    this.#matProgs.clear();
    this.#postProgs.clear();
  }
}

export const createWebGl2Tracker = (gl: WebGL2RenderingContext): WebGl2ResourceTracker =>
  new GlResourcePool(gl);
