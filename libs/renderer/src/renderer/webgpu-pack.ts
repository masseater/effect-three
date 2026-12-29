import {
  EIGHT,
  FIVE,
  FOUR,
  HALF,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Identity, mat4Multiply } from "@effect-three/math/math";
import { Array as EffArray, Option, Predicate } from "effect";

import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureFormat,
} from "#/types.ts";

import type {
  WebGpuBlendFactor,
  WebGpuBlendState,
  WebGpuColorTargetState,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import type { ExtractedGeometry, PackedLights } from "./scene-utils.ts";
import {
  resolveGpuBlendFactor,
  resolveGpuBlendOperation,
  resolveGpuTextureFormat,
} from "./texture-formats.ts";

/** @hime5 effect-three.renderer.webgpu-pack.map-mode-read */
export const GPU_MAP_MODE_READ = 1;
/** @hime5 effect-three.renderer.webgpu-pack.buf-map-read */
export const GPU_BUF_MAP_READ = 1;
/** @hime5 effect-three.renderer.webgpu-pack.buf-copy-dst */
export const GPU_BUF_COPY_DST = 8;
/** @hime5 effect-three.renderer.webgpu-pack.buf-index */
export const GPU_BUF_INDEX = 16;
/** @hime5 effect-three.renderer.webgpu-pack.buf-vertex */
export const GPU_BUF_VERTEX = 32;
/** @hime5 effect-three.renderer.webgpu-pack.buf-uniform */
export const GPU_BUF_UNIFORM = 64;
/** @hime5 effect-three.renderer.webgpu-pack.tex-copy-src */
export const GPU_TEX_COPY_SRC = 1;
/** @hime5 effect-three.renderer.webgpu-pack.tex-copy-dst */
export const GPU_TEX_COPY_DST = 2;
/** @hime5 effect-three.renderer.webgpu-pack.tex-binding */
export const GPU_TEX_BINDING = 4;
/** @hime5 effect-three.renderer.webgpu-pack.tex-render */
export const GPU_TEX_RENDER_ATTACHMENT = 16;
/** @hime5 effect-three.renderer.webgpu-pack.vert-stride */
export const GPU_VERTEX_STRIDE_BYTES = 32;
/** @hime5 effect-three.renderer.webgpu-pack.default-shadow-bias */
export const DEFAULT_SHADOW_BIAS = 0.002;

/** @hime5 effect-three.renderer.webgpu-pack.layout-consts */
const PACK = {
  rowAlign: 256,
  drawFloats: 80,
  matFloats: 72,
  lightFloats: 64,
  off20: 20,
  off24: 24,
  off28: 28,
  off32: 32,
  off36: 36,
  off40: 40,
  off44: 44,
  off48: 48,
  off56: 56,
  off64: 64,
} as const;

/** @hime5 effect-three.renderer.webgpu-pack.mat-uniform-spec */
export interface MaterialUniformPackSpec {
  readonly material: MaterialDescriptor;
  readonly camera: CameraState;
  readonly lights: PackedLights;
  readonly exposure: number;
  readonly hasAlbedoMap: number;
  readonly width?: number;
  readonly height?: number;
  readonly hasShadowMap?: number;
  readonly shadowBias?: number;
  readonly lightShadowMatrix?: Mat4;
}

/** @hime5 effect-three.renderer.webgpu-pack.clip-gl-to-gpu */
const CLIP_GL_TO_GPU: Mat4 = [
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ONE,
];

/** @hime5 effect-three.renderer.webgpu-pack.blend-presets */
const PRESET_GPU_BLENDS: Readonly<Record<string, WebGpuBlendState>> = {
  additive: {
    color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
  },
  subtractive: {
    color: { srcFactor: "src-alpha", dstFactor: "one", operation: "reverse-subtract" },
    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
  },
  multiply: {
    color: { srcFactor: "dst", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  },
};

/** @hime5 effect-three.renderer.webgpu-pack.blit-vert */
const MIP_BLIT_VERT_WGSL = EffArray.join(
  [
    "struct BlitOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> }",
    "@vertex fn main(@builtin(vertex_index) idx: u32) -> BlitOut {",
    "  var pts = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));",
    "  var uvs = array<vec2<f32>, 3>(vec2<f32>(0.0, 1.0), vec2<f32>(2.0, 1.0), vec2<f32>(0.0, -1.0));",
    "  return BlitOut(vec4<f32>(pts[idx], 0.0, 1.0), uvs[idx]);",
    "}",
  ],
  "\n",
);

/** @hime5 effect-three.renderer.webgpu-pack.blit-frag */
const MIP_BLIT_FRAG_WGSL = EffArray.join(
  [
    "@group(0) @binding(0) var srcTex: texture_2d<f32>;",
    "@group(0) @binding(1) var srcSmp: sampler;",
    "@fragment fn main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {",
    "  return textureSample(srcTex, srcSmp, uv);",
    "}",
  ],
  "\n",
);

/** @hime5 effect-three.renderer.webgpu-pack.blit-pipes */
const MIP_BLIT_PIPELINES = new WeakMap<WebGpuDeviceLike, Map<string, WebGpuPipelineLike>>();

/** @hime5 effect-three.renderer.webgpu-pack.blit-samplers */
const MIP_BLIT_SAMPLERS = new WeakMap<WebGpuDeviceLike, object>();

export const alignBytesPerRow = (width: number, bytesPerPixel: number = FOUR): number =>
  Math.ceil((width * bytesPerPixel) / PACK.rowAlign) * PACK.rowAlign;

export const alignBufferSize = (bytes: number): number =>
  Math.max(FOUR, Math.ceil(bytes / FOUR) * FOUR);

export const computeGpuProj = (camera: CameraState): Mat4 => {
  if (camera.depthMode === "webgl-neg-one-to-one") {
    return mat4Multiply(CLIP_GL_TO_GPU, camera.projectionMatrix);
  }
  return camera.projectionMatrix;
};

export const computeGpuViewProj = (camera: CameraState): Mat4 =>
  mat4Multiply(computeGpuProj(camera), camera.viewMatrix);

const writeInterleavedVertex = (data: ExtractedGeometry, out: Float32Array, idx: number): void => {
  const pOff = idx * THREE;
  const uOff = idx * TWO;
  out.set(
    [
      data.positions[pOff] ?? ZERO,
      data.positions[pOff + ONE] ?? ZERO,
      data.positions[pOff + TWO] ?? ZERO,
      data.normals[pOff] ?? ZERO,
      data.normals[pOff + ONE] ?? ZERO,
      data.normals[pOff + TWO] ?? ONE,
      data.uvs[uOff] ?? ZERO,
      data.uvs[uOff + ONE] ?? ZERO,
    ],
    idx * EIGHT,
  );
};

export const interleaveVertexData = (data: ExtractedGeometry): Float32Array => {
  const out = new Float32Array(data.vertexCount * EIGHT);
  for (let idx = ZERO; idx < data.vertexCount; idx += ONE) {
    writeInterleavedVertex(data, out, idx);
  }
  return out;
};

const packNormalCols = (out: Float32Array, modelMatrix: Mat4): void => {
  const norm = mat3NormalMatrix(modelMatrix);
  out.set([norm[ZERO], norm[ONE], norm[TWO], ZERO], PACK.off32);
  out.set([norm[THREE], norm[FOUR], norm[FIVE], ZERO], PACK.off36);
  out.set([norm[SIX], norm[SEVEN], norm[EIGHT], ZERO], PACK.off40);
};

export const packDrawUniforms = (
  modelMatrix: Mat4,
  viewProjMatrix: Mat4,
  camera: CameraState,
): Float32Array => {
  const out = new Float32Array(PACK.drawFloats);
  out.set(modelMatrix, ZERO);
  out.set(viewProjMatrix, SIXTEEN);
  packNormalCols(out, modelMatrix);
  out.set([camera.position.x, camera.position.y, camera.position.zz, ZERO], PACK.off44);
  out.set(camera.viewMatrix, PACK.off48);
  out.set(computeGpuProj(camera), PACK.off64);
  return out;
};

const packLightEnvUniforms = (
  out: Float32Array,
  lights: PackedLights,
  shadow: Readonly<{ hasShadowMap: number; shadowBias: number }>,
): void => {
  out.set(
    [lights.ambient[ZERO], lights.ambient[ONE], lights.ambient[TWO], lights.lightCount],
    PACK.off20,
  );
  out.set(
    [lights.hemiSky[ZERO], lights.hemiSky[ONE], lights.hemiSky[TWO], lights.hasHemi],
    PACK.off24,
  );
  out.set(
    [lights.hemiGround[ZERO], lights.hemiGround[ONE], lights.hemiGround[TWO], shadow.hasShadowMap],
    PACK.off28,
  );
  out.set(
    [lights.hemiDir[ZERO], lights.hemiDir[ONE], lights.hemiDir[TWO], shadow.shadowBias],
    PACK.off32,
  );
};

const packMaterialTail = (out: Float32Array, spec: MaterialUniformPackSpec): void => {
  const safeW = Math.max(ONE, spec.width ?? ONE);
  const safeH = Math.max(ONE, spec.height ?? ONE);
  out.set([safeW, safeH, ONE / safeW, ONE / safeH], PACK.off36);
  out.set(spec.camera.viewMatrix, PACK.off40);
  out.set(spec.lightShadowMatrix ?? mat4Identity(), PACK.off56);
};

export const packMaterialUniforms = (spec: MaterialUniformPackSpec): Float32Array => {
  const { material, camera, lights } = spec;
  const out = new Float32Array(PACK.matFloats);
  out.set([material.color.red, material.color.green, material.color.blue, material.opacity], ZERO);
  out.set(
    [
      material.emissive.red,
      material.emissive.green,
      material.emissive.blue,
      material.emissiveIntensity,
    ],
    FOUR,
  );
  out.set(
    [material.roughness, material.metalness, material.clearcoat, material.clearcoatRoughness],
    EIGHT,
  );
  out.set([spec.exposure, material.alphaTest, spec.hasAlbedoMap, camera.near], TWELVE);
  out.set([camera.position.x, camera.position.y, camera.position.zz, camera.far], SIXTEEN);
  packLightEnvUniforms(out, lights, {
    hasShadowMap: spec.hasShadowMap ?? ZERO,
    shadowBias: spec.shadowBias ?? ZERO,
  });
  packMaterialTail(out, spec);
  return out;
};

export const packLightUniforms = (lights: PackedLights): Float32Array => {
  const out = new Float32Array(PACK.lightFloats);
  out.set(lights.posType, ZERO);
  out.set(lights.colorInt, SIXTEEN);
  out.set(lights.dirDecay, PACK.off32);
  out.set(lights.spotParams, PACK.off48);
  return out;
};

export const makeIdentityCameraState = (): CameraState => ({
  kind: "orthographic",
  depthMode: "webgpu-zero-to-one",
  position: { x: ZERO, y: ZERO, zz: ZERO },
  quaternion: { x: ZERO, y: ZERO, zz: ZERO, ww: ONE },
  worldMatrix: mat4Identity(),
  viewMatrix: mat4Identity(),
  projectionMatrix: mat4Identity(),
  near: ZERO,
  far: ONE,
});

const customBlendState = (material: MaterialDescriptor): WebGpuBlendState => {
  const op = resolveGpuBlendOperation(material.blendEquation);
  const srcFactor = resolveGpuBlendFactor(material.blendSrc);
  const dstFactor = resolveGpuBlendFactor(material.blendDst);
  return {
    color: { srcFactor, dstFactor, operation: op },
    alpha: { srcFactor, dstFactor, operation: op },
  };
};

const normalGpuBlendState = (premultiplied: boolean): WebGpuBlendState => {
  let srcFactor: WebGpuBlendFactor = "src-alpha";
  if (premultiplied) {
    srcFactor = "one";
  }
  return {
    color: { srcFactor, dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };
};

const gpuBlendStateForMaterial = (
  material: MaterialDescriptor,
): Option.Option<WebGpuBlendState> => {
  const opaqueNormal =
    material.blending === "normal" && !material.transparent && material.opacity >= ONE;
  if (material.blending === "none" || opaqueNormal) {
    return Option.none();
  }
  if (material.blending === "custom") {
    return Option.some(customBlendState(material));
  }
  const preset = PRESET_GPU_BLENDS[material.blending];
  if (Predicate.isNotUndefined(preset)) {
    return Option.some(preset);
  }
  return Option.some(normalGpuBlendState(material.premultipliedAlpha));
};

const colorTargetForAttachment = (
  att: MrtAttachmentSpec,
  matBlend: Option.Option<WebGpuBlendState>,
): WebGpuColorTargetState => {
  const format = resolveGpuTextureFormat(att.format);
  const mode = att.blendMode ?? "material";
  if (mode === "none") {
    return { format };
  }
  if (mode === "normal") {
    return { format, blend: normalGpuBlendState(false) };
  }
  if (Option.isSome(matBlend)) {
    return { format, blend: matBlend.value };
  }
  return { format };
};

export const buildGpuColorTargets = (
  material: MaterialDescriptor,
  primaryFormat: WebGpuTextureFormat,
  attachments: readonly MrtAttachmentSpec[] | undefined,
): readonly WebGpuColorTargetState[] => {
  const matBlend = gpuBlendStateForMaterial(material);
  if (Predicate.isUndefined(attachments) || attachments.length === ZERO) {
    if (Option.isSome(matBlend)) {
      return [{ format: primaryFormat, blend: matBlend.value }];
    }
    return [{ format: primaryFormat }];
  }
  const out: WebGpuColorTargetState[] = [];
  for (const att of attachments) {
    out.push(colorTargetForAttachment(att, matBlend));
  }
  return out;
};

export const canGpuBlitMipmaps = (format: TextureFormat): boolean =>
  format === "rgba8unorm" ||
  format === "rg8unorm" ||
  format === "r8unorm" ||
  format === "rgba16float" ||
  format === "rg16float";

const getMipBlitPipeline = (
  device: WebGpuDeviceLike,
  format: WebGpuTextureFormat,
): WebGpuPipelineLike =>
  MIP_BLIT_PIPELINES.getOrInsertComputed(
    device,
    () => new Map<string, WebGpuPipelineLike>(),
  ).getOrInsertComputed(format, () =>
    device.createRenderPipeline({
      vertModule: device.createShaderModule({ code: MIP_BLIT_VERT_WGSL }),
      fragModule: device.createShaderModule({ code: MIP_BLIT_FRAG_WGSL }),
      vertexBuffers: [],
      targets: [{ format }],
      cullMode: "none",
      depthWriteEnabled: false,
      depthCompare: "always",
      hasDepth: false,
    }),
  );

const getMipBlitSampler = (device: WebGpuDeviceLike): object =>
  MIP_BLIT_SAMPLERS.getOrInsertComputed(device, () =>
    device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    }),
  );

const encodeBlitMipLevel = (
  device: WebGpuDeviceLike,
  enc: ReturnType<WebGpuDeviceLike["createCommandEncoder"]>,
  spec: Readonly<{
    tex: WebGpuTextureLike;
    pipe: WebGpuPipelineLike;
    sampler: object;
    mip: number;
    layer: number;
  }>,
): void => {
  const srcView = spec.tex.createView({
    dimension: "2d",
    baseMipLevel: spec.mip - ONE,
    mipLevelCount: ONE,
    baseArrayLayer: spec.layer,
    arrayLayerCount: ONE,
  });
  const dstView = spec.tex.createView({
    dimension: "2d",
    baseMipLevel: spec.mip,
    mipLevelCount: ONE,
    baseArrayLayer: spec.layer,
    arrayLayerCount: ONE,
  });
  const bg = device.createBindGroup({
    layout: spec.pipe.getBindGroupLayout(ZERO),
    entries: [
      { binding: ZERO, resource: { kind: "texture-view", view: srcView } },
      { binding: ONE, resource: { kind: "sampler", sampler: spec.sampler } },
    ],
  });
  const pass = enc.beginRenderPass({
    colorView: dstView,
    clearColor: [ZERO, ZERO, ZERO, ZERO],
    depthView: {},
  });
  pass.setPipeline(spec.pipe);
  pass.setBindGroup(ZERO, bg);
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(THREE, ONE, ZERO, ZERO);
  }
  pass.end();
};

export const generateGpuBlitMipmaps = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{ format: TextureFormat; mipLevelCount: number; layer: number }>,
): void => {
  if (spec.mipLevelCount <= ONE || !canGpuBlitMipmaps(spec.format)) {
    return;
  }
  const pipe = getMipBlitPipeline(device, resolveGpuTextureFormat(spec.format));
  const sampler = getMipBlitSampler(device);
  const enc = device.createCommandEncoder();
  for (let mip = ONE; mip < spec.mipLevelCount; mip += ONE) {
    encodeBlitMipLevel(device, enc, { tex, pipe, sampler, mip, layer: spec.layer });
  }
  device.queue.submit([enc.finish()]);
};
