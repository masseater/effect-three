import {
  EIGHT,
  FIVE,
  FOUR,
  HALF,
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
import { Array as EffArray, Option, Predicate } from "effect";

import { computeGpuProj } from "#/camera/index.ts";
import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureDescriptor,
} from "#/types.ts";

import {
  resolveAttachmentBlend,
  resolveGpuBlendFactor,
  resolveGpuBlendOperation,
  resolveGpuTextureFormat,
  resolveMaterialBlend,
} from "./material-blend.ts";
import type { MaterialBlend } from "./material-blend.ts";
import type {
  WebGpuBindEntry,
  WebGpuBlendState,
  WebGpuColorTargetState,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { NO_ENVIRONMENT, SPRITE_CENTER } from "./scene-utils.ts";
import type {
  EnvironmentUniforms,
  ExtractedGeometry,
  PackedLights,
  SceneDrawItem,
} from "./scene-utils.ts";
import { resolveUserTextureTarget } from "./webgpu-mip-blit.ts";

export { applyGpuRasterValues } from "./webgpu-stencil.ts";
export { dfgLutTexture } from "@effect-three/shading/materials";
export {
  canGpuBlitMipmaps,
  generateGpuBlitMipmaps,
  resolveUserTextureTarget,
} from "./webgpu-mip-blit.ts";
export { packSceneLights } from "./scene-lights.ts";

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
  drawFloats: 108,
  matFloats: 136,
  off20: 20,
  off24: 24,
  off28: 28,
  off32: 32,
  off36: 36,
  off40: 40,
  off44: 44,
  off48: 48,
  off64: 64,
  off80: 80,
  off96: 96,
  off100: 100,
  off104: 104,
  off116: 116,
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
  out.set([ONE, ZERO], PACK.off96);
  return out;
};

/** @hime5 effect-three.renderer.webgpu-pack.screen-measure */
export interface ScreenMeasure {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly logicalHeight: number;
}

export const measureScreen = (
  state: Readonly<{ getPixelRatio: () => number; getHeight: () => number }>,
  size: Readonly<{ width: number; height: number }>,
): ScreenMeasure => ({
  width: size.width,
  height: size.height,
  pixelRatio: state.getPixelRatio(),
  logicalHeight: state.getHeight(),
});

export const packPlacement = (
  { rotation, size }: MaterialDescriptor,
  center: Readonly<{ x: number; y: number }> = SPRITE_CENTER,
): readonly number[] => [rotation, size, center.x, center.y];

export const packScreen = (screen: ScreenMeasure): readonly number[] => [
  screen.width,
  screen.height,
  screen.pixelRatio,
  screen.logicalHeight * HALF,
];

/** @hime5 effect-three.renderer.webgpu-pack.surface-draw */
interface SurfaceDraw {
  readonly item: Pick<SceneDrawItem, "modelMatrix" | "material" | "center">;
  readonly viewProj: Mat4;
  readonly camera: CameraState;
  readonly screen: ScreenMeasure;
}

export const packSurfaceDraw = ({ item, viewProj, camera, screen }: SurfaceDraw): Float32Array => {
  const out = packDrawUniforms(item.modelMatrix, viewProj, camera);
  out.set([item.material.displacementScale, item.material.displacementBias], PACK.off96);
  out.set(packPlacement(item.material, item.center), PACK.off100);
  out.set(packScreen(screen), PACK.off104);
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

export const packMapUniforms = (material: MaterialDescriptor): Float32Array =>
  new Float32Array([
    material.normalScale.x,
    material.normalScale.y,
    material.clearcoatNormalScale.x,
    material.clearcoatNormalScale.y,
    material.aoMapIntensity,
    material.lightMapIntensity,
    material.bumpScale,
    material.iridescenceThicknessMinimum,
    material.transmission,
    material.thickness,
    material.attenuationDistance,
    material.dispersion,
    material.attenuationColor.red,
    material.attenuationColor.green,
    material.attenuationColor.blue,
    material.refractionRatio,
    material.dashSize,
    material.gapSize,
    material.dashOffset,
    material.scale,
  ]);

const packLightEnvUniforms = (out: Float32Array, lights: PackedLights): void => {
  out.set(lights.ambient, PACK.off20);
  out.set(lights.counts, PACK.off24);
};

const packSurfaceExtras = (
  out: Float32Array,
  { material, environment = NO_ENVIRONMENT }: MaterialUniformPackSpec,
): void => {
  out.set(packLayerUniforms(material), PACK.off80);
  out.set(environment.params, PACK.off96);
  out.set(environment.rotation, PACK.off100);
  out.set(packMapUniforms(material), PACK.off116);
};

const packMaterialTail = (out: Float32Array, spec: MaterialUniformPackSpec): void => {
  const safeW = Math.max(ONE, spec.width ?? ONE);
  const safeH = Math.max(ONE, spec.height ?? ONE);
  out.set([safeW, safeH, ONE / safeW, ONE / safeH], PACK.off28);
  out.set(spec.camera.viewMatrix, PACK.off32);
  out.set(computeGpuProj(spec.camera), PACK.off48);
  out.set(spec.camera.worldMatrix, PACK.off64);
  packSurfaceExtras(out, spec);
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
  const fields = [lights.posType, lights.colorInt, lights.dirDecay, lights.spotParams];
  const out = new Float32Array(fields.length * lights.posType.length);
  for (const [index, field] of fields.entries()) {
    out.set(field, index * lights.posType.length);
  }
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

/** @hime5 effect-three.renderer.webgpu-pack.factorless */
const FACTORLESS_EQUATIONS = new Set<string>(["min", "max"]);

const gpuBlendComponent = ([
  src,
  dst,
  equation = "add",
]: MaterialBlend["color"]): WebGpuBlendState["color"] => {
  const operation = resolveGpuBlendOperation(equation);
  if (FACTORLESS_EQUATIONS.has(equation)) {
    return { srcFactor: "one", dstFactor: "one", operation };
  }
  return {
    srcFactor: resolveGpuBlendFactor(src),
    dstFactor: resolveGpuBlendFactor(dst),
    operation,
  };
};

/** @hime5 effect-three.renderer.webgpu-pack.write-masks */
const WRITE_MASKS = { true: 15, false: 0 } as const;

const gpuColorTarget = (
  format: WebGpuTextureFormat,
  blend: Option.Option<MaterialBlend>,
  { colorWrite }: MaterialDescriptor,
): WebGpuColorTargetState => {
  const writeMask = WRITE_MASKS[`${colorWrite}`];
  if (Option.isNone(blend)) {
    return { format, writeMask };
  }
  const { color, alpha } = blend.value;
  return {
    format,
    writeMask,
    blend: { color: gpuBlendComponent(color), alpha: gpuBlendComponent(alpha) },
  };
};

export const buildGpuColorTargets = (
  material: MaterialDescriptor,
  primaryFormat: WebGpuTextureFormat,
  attachments: readonly MrtAttachmentSpec[] | undefined,
): readonly WebGpuColorTargetState[] => {
  if (Predicate.isUndefined(attachments) || attachments.length === ZERO) {
    return [gpuColorTarget(primaryFormat, resolveMaterialBlend(material), material)];
  }
  return EffArray.map((att: MrtAttachmentSpec) => {
    const blend = resolveAttachmentBlend(att, material);
    return gpuColorTarget(resolveGpuTextureFormat(att.format), blend, material);
  })(attachments);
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

/** @hime5 effect-three.renderer.webgpu-pack.table-tracker */
interface TableTracker {
  readonly getTexture: (texture: TextureDescriptor) => WebGpuTextureLike;
  readonly getSampler: (texture: TextureDescriptor) => object;
}

const tableEntries = (
  tracker: TableTracker,
  table: TextureDescriptor,
  binding: number,
): readonly WebGpuBindEntry[] => [
  {
    binding,
    resource: {
      kind: "texture-view",
      view: tracker.getTexture(table).createView({ dimension: "2d" }),
    },
  },
  {
    binding: binding + ONE,
    resource: { kind: "sampler", sampler: tracker.getSampler(table) },
  },
];

export const dfgLutEntries = (tracker: TableTracker): readonly WebGpuBindEntry[] =>
  tableEntries(tracker, dfgLutTexture(), SEVEN);

export const areaTableEntries = (
  tracker: TableTracker,
  { areaTable }: PackedLights,
): readonly WebGpuBindEntry[] =>
  Option.match(areaTable, {
    onNone: () => [],
    onSome: (table) => tableEntries(tracker, table, TEN + ONE),
  });
