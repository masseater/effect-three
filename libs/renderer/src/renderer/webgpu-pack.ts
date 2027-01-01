import {
  EIGHT,
  FIVE,
  FOUR,
  NINE,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  TEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Identity, mat4Multiply } from "@effect-three/math/math";
import { dfgLutTexture } from "@effect-three/shading/materials";
import { Option, Predicate } from "effect";

import { computeGpuProj } from "#/camera/index.ts";
import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureDescriptor,
} from "#/types.ts";

import type {
  WebGpuBindEntry,
  WebGpuBlendFactor,
  WebGpuBlendState,
  WebGpuColorTargetState,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { NO_ENVIRONMENT } from "./scene-utils.ts";
import type { EnvironmentUniforms, ExtractedGeometry, PackedLights } from "./scene-utils.ts";
import {
  resolveGpuBlendFactor,
  resolveGpuBlendOperation,
  resolveGpuTextureFormat,
} from "./texture-formats.ts";
import { resolveUserTextureTarget } from "./webgpu-mip-blit.ts";

export { dfgLutTexture } from "@effect-three/shading/materials";
export {
  canGpuBlitMipmaps,
  generateGpuBlitMipmaps,
  resolveUserTextureTarget,
} from "./webgpu-mip-blit.ts";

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

/** @hime5 effect-three.renderer.webgpu-pack.layout-consts */
const PACK = {
  rowAlign: 256,
  drawFloats: 96,
  matFloats: 124,
  lightFloats: 128,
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
  off72: 72,
  off80: 80,
  off88: 88,
  off96: 96,
  off104: 104,
  off108: 108,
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
  readonly environment?: EnvironmentUniforms;
}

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

export const alignBytesPerRow = (width: number, bytesPerPixel: number = FOUR): number =>
  Math.ceil((width * bytesPerPixel) / PACK.rowAlign) * PACK.rowAlign;

export const alignBufferSize = (bytes: number): number =>
  Math.max(FOUR, Math.ceil(bytes / FOUR) * FOUR);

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
  out.set(camera.worldMatrix, PACK.off80);
  return out;
};

export const packLayerUniforms = (material: MaterialDescriptor): Float32Array => {
  const { specularColor, sheenColor, sheen } = material;
  let specularWeight = material.specularIntensity;
  if (material.kind === "phong") {
    specularWeight = material.shininess;
  }
  return new Float32Array([
    specularColor.red,
    specularColor.green,
    specularColor.blue,
    specularWeight,
    sheenColor.red * sheen,
    sheenColor.green * sheen,
    sheenColor.blue * sheen,
    material.sheenRoughness,
    material.iridescence,
    material.iridescenceIor,
    material.iridescenceThickness,
    material.ior,
    material.diffuseRoughness,
    material.retroreflectivity,
    material.anisotropy * Math.cos(material.anisotropyRotation),
    material.anisotropy * Math.sin(material.anisotropyRotation),
  ]);
};

const packLightEnvUniforms = (out: Float32Array, lights: PackedLights): void => {
  out.set(
    [lights.ambient[ZERO], lights.ambient[ONE], lights.ambient[TWO], lights.lightCount],
    PACK.off20,
  );
  out.set(
    [lights.hemiSky[ZERO], lights.hemiSky[ONE], lights.hemiSky[TWO], lights.hasHemi],
    PACK.off24,
  );
  out.set(
    [lights.hemiGround[ZERO], lights.hemiGround[ONE], lights.hemiGround[TWO], ZERO],
    PACK.off28,
  );
  out.set([lights.hemiDir[ZERO], lights.hemiDir[ONE], lights.hemiDir[TWO], ZERO], PACK.off32);
};

const packMaterialTail = (out: Float32Array, spec: MaterialUniformPackSpec): void => {
  const safeW = Math.max(ONE, spec.width ?? ONE);
  const safeH = Math.max(ONE, spec.height ?? ONE);
  out.set([safeW, safeH, ONE / safeW, ONE / safeH], PACK.off36);
  out.set(spec.camera.viewMatrix, PACK.off40);
  out.set(computeGpuProj(spec.camera), PACK.off56);
  out.set(spec.camera.worldMatrix, PACK.off72);
  out.set(packLayerUniforms(spec.material), PACK.off88);
  const { params, rotation } = spec.environment ?? NO_ENVIRONMENT;
  out.set(params, PACK.off104);
  out.set(rotation, PACK.off108);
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
  packLightEnvUniforms(out, lights);
  packMaterialTail(out, spec);
  return out;
};

export const packLightUniforms = (lights: PackedLights): Float32Array => {
  const out = new Float32Array(PACK.lightFloats);
  out.set(lights.posType, ZERO);
  out.set(lights.colorInt, PACK.off32);
  out.set(lights.dirDecay, PACK.off64);
  out.set(lights.spotParams, PACK.off96);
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

export const environmentEntries = (
  tracker: Parameters<typeof resolveUserTextureTarget>[0] &
    Readonly<{ getSampler: (desc?: TextureDescriptor) => object }>,
  environment: EnvironmentUniforms,
): readonly WebGpuBindEntry[] => {
  const resolved = resolveUserTextureTarget(
    tracker,
    Option.getOrUndefined(environment.texture),
    "cube",
  );
  return [
    {
      binding: NINE,
      resource: {
        kind: "texture-view",
        view: resolved.texture.createView({ dimension: "cube" }),
      },
    },
    {
      binding: TEN,
      resource: {
        kind: "sampler",
        sampler: tracker.getSampler(Option.getOrUndefined(resolved.descOpt)),
      },
    },
  ];
};

export const dfgLutEntries = (
  tracker: Readonly<{
    getTexture: (texture: ReturnType<typeof dfgLutTexture>) => WebGpuTextureLike;
    getSampler: (texture: ReturnType<typeof dfgLutTexture>) => object;
  }>,
): readonly WebGpuBindEntry[] => [
  {
    binding: SEVEN,
    resource: {
      kind: "texture-view",
      view: tracker.getTexture(dfgLutTexture()).createView({ dimension: "2d" }),
    },
  },
  {
    binding: EIGHT,
    resource: { kind: "sampler", sampler: tracker.getSampler(dfgLutTexture()) },
  },
];
