import { mat3NormalMatrix, mat4Identity, mat4Multiply } from "@effect-three/math/math";
import {
  BOX_CORNERS,
  BOX_EDGES,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_X,
  MAT4_SIZE,
  MIDPOINT,
  NOTHING,
  NO_ITEMS,
  STEP,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { dfgLutTexture } from "@effect-three/shading/materials";
import { Array as EffArray, Option, Predicate } from "effect";

import { computeGpuProj } from "#/camera/index.ts";
import { NO_ENVIRONMENT } from "#/renderer/environment/index.ts";
import type { EnvironmentUniforms } from "#/renderer/environment/index.ts";
import type { PackedLights } from "#/renderer/frame-state/index.ts";
import { resolveAttachmentBlend, resolveMaterialBlend } from "#/renderer/material-blend.ts";
import type { MaterialBlend } from "#/renderer/material-blend.ts";
import type { ExtractedGeometry } from "#/renderer/scene-collect/index.ts";

import {
  SPRITE_CENTER,
  resolveGpuBlendFactor,
  resolveGpuTextureFormat,
  resolveUserTextureTarget,
} from "./webgpu-mip-blit.ts";
import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  SceneDrawItem,
  TextureDescriptor,
  WebGpuBindEntry,
  WebGpuBlendState,
  WebGpuColorTargetState,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./webgpu-mip-blit.ts";

export { resolveEnvironment } from "#/renderer/environment/index.ts";
export { applyGpuRasterValues } from "./native/index.ts";
export {
  BLIT_FORMATS,
  generateGpuBlitMipmaps,
  resolveUserTextureTarget,
} from "./webgpu-mip-blit.ts";
export type { EnvironmentUniforms } from "#/renderer/environment/index.ts";
export { packSceneLights } from "#/renderer/frame-state/index.ts";

export { mat4Identity } from "@effect-three/math/math";

/** @hime5 effect-three.renderer.webgpu-pack.binding-table */
const BINDING = { dfg: 7, area: 11 } as const;

export { dfgLutTexture } from "@effect-three/shading/materials";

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

export const alignBytesPerRow = (width: number, bytesPerPixel: number = VEC4_SIZE): number =>
  Math.ceil((width * bytesPerPixel) / PACK.rowAlign) * PACK.rowAlign;

export const alignBufferSize = (bytes: number): number =>
  Math.max(WORD_BYTES, Math.ceil(bytes / WORD_BYTES) * WORD_BYTES);

export const computeGpuViewProj = (camera: CameraState): Mat4 =>
  mat4Multiply(computeGpuProj(camera), camera.viewMatrix);

const writeInterleavedVertex = (
  data: ExtractedGeometry,
  out: Float32Array,
  idx: number,
): Float32Array => {
  const pOff = idx * VEC3_SIZE;
  const uOff = idx * TWICE;
  out.set(
    [
      data.positions[pOff] ?? NOTHING,
      data.positions[pOff + Y_OFFSET] ?? NOTHING,
      data.positions[pOff + Z_OFFSET] ?? NOTHING,
      data.normals[pOff] ?? NOTHING,
      data.normals[pOff + Y_OFFSET] ?? NOTHING,
      data.normals[pOff + Z_OFFSET] ?? WHOLE,
      data.uvs[uOff] ?? NOTHING,
      data.uvs[uOff + Y_OFFSET] ?? NOTHING,
    ],
    idx * BOX_CORNERS,
  );
  return out;
};

export const interleaveVertexData = (data: ExtractedGeometry): Float32Array => {
  const out = new Float32Array(data.vertexCount * BOX_CORNERS);
  for (let idx = 0; idx < data.vertexCount; idx += STEP) {
    writeInterleavedVertex(data, out, idx);
  }
  return out;
};

const packNormalCols = (out: Float32Array, modelMatrix: Mat4): Float32Array => {
  const norm = mat3NormalMatrix(modelMatrix);
  out.set([norm[X_OFFSET], norm[Y_OFFSET], norm[Z_OFFSET], NOTHING], PACK.off32);
  out.set([norm[W_OFFSET], norm[COLUMN_Y_ROW_X], norm[COLUMN_Y_ROW_Y], NOTHING], PACK.off36);
  out.set([norm[COLUMN_Y_ROW_Z], norm[COLUMN_Y_ROW_W], norm[COLUMN_Z_ROW_X], NOTHING], PACK.off40);
  return out;
};

export const packDrawUniforms = (
  modelMatrix: Mat4,
  viewProjMatrix: Mat4,
  camera: CameraState,
): Float32Array => {
  const out = new Float32Array(PACK.drawFloats);
  out.set(modelMatrix, NOTHING);
  out.set(viewProjMatrix, MAT4_SIZE);
  packNormalCols(out, modelMatrix);
  out.set([camera.position.x, camera.position.y, camera.position.zz, NOTHING], PACK.off44);
  out.set(camera.viewMatrix, PACK.off48);
  out.set(computeGpuProj(camera), PACK.off64);
  out.set(camera.worldMatrix, PACK.off80);
  out.set([WHOLE, NOTHING], PACK.off96);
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
  screen.logicalHeight * MIDPOINT,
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

const packLightEnvUniforms = (out: Float32Array, lights: PackedLights): Float32Array => {
  out.set(lights.ambient, PACK.off20);
  out.set(lights.counts, PACK.off24);
  return out;
};

const packSurfaceExtras = (
  out: Float32Array,
  { material, environment = NO_ENVIRONMENT }: MaterialUniformPackSpec,
): Float32Array => {
  out.set(packLayerUniforms(material), PACK.off80);
  out.set(environment.params, PACK.off96);
  out.set(environment.rotation, PACK.off100);
  out.set(packMapUniforms(material), PACK.off116);
  return out;
};

const packMaterialTail = (out: Float32Array, spec: MaterialUniformPackSpec): Float32Array => {
  const safeW = Math.max(WHOLE, spec.width ?? WHOLE);
  const safeH = Math.max(WHOLE, spec.height ?? WHOLE);
  out.set([safeW, safeH, WHOLE / safeW, WHOLE / safeH], PACK.off28);
  out.set(spec.camera.viewMatrix, PACK.off32);
  out.set(computeGpuProj(spec.camera), PACK.off48);
  out.set(spec.camera.worldMatrix, PACK.off64);
  packSurfaceExtras(out, spec);
  return out;
};

export const packMaterialUniforms = (spec: MaterialUniformPackSpec): Float32Array => {
  const { material, camera, lights } = spec;
  const out = new Float32Array(PACK.matFloats);
  out.set(
    [material.color.red, material.color.green, material.color.blue, material.opacity],
    NOTHING,
  );
  out.set(
    [
      material.emissive.red,
      material.emissive.green,
      material.emissive.blue,
      material.emissiveIntensity,
    ],
    VEC4_SIZE,
  );
  out.set(
    [material.roughness, material.metalness, material.clearcoat, material.clearcoatRoughness],
    BOX_CORNERS,
  );
  out.set([spec.exposure, material.alphaTest, spec.hasAlbedoMap, camera.near], BOX_EDGES);
  out.set([camera.position.x, camera.position.y, camera.position.zz, camera.far], MAT4_SIZE);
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
  position: { x: 0, y: 0, zz: 0 },
  quaternion: { x: 0, y: 0, zz: 0, ww: 1 },
  worldMatrix: mat4Identity(),
  viewMatrix: mat4Identity(),
  projectionMatrix: mat4Identity(),
  near: 0,
  far: 1,
});

/** @hime5 effect-three.renderer.webgpu-pack.factorless */
const FACTORLESS_EQUATIONS = new Set<string>(["min", "max"]);

const gpuBlendComponent = ([
  src,
  dst,
  equation = "add",
]: MaterialBlend["color"]): WebGpuBlendState["color"] => {
  const operation = equation;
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
  if (Predicate.isUndefined(attachments) || attachments.length === NO_ITEMS) {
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
      binding: 9,
      resource: {
        kind: "texture-view",
        view: resolved.texture.createView({ dimension: "cube" }),
      },
    },
    {
      binding: 10,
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
    binding: binding + STEP,
    resource: { kind: "sampler", sampler: tracker.getSampler(table) },
  },
];

export const dfgLutEntries = (tracker: TableTracker): readonly WebGpuBindEntry[] =>
  tableEntries(tracker, dfgLutTexture(), BINDING.dfg);

export const areaTableEntries = (
  tracker: TableTracker,
  { areaTable }: PackedLights,
): readonly WebGpuBindEntry[] =>
  Option.match(areaTable, {
    onNone: () => [],
    onSome: (table) => tableEntries(tracker, table, BINDING.area),
  });
