import {
  BYTE_MAX,
  EIGHT,
  FIVE,
  FOUR,
  NINE,
  ONE,
  SIX,
  TEN,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import {
  frustumFromProjection,
  mat4Multiply,
  vec3ApplyMat4,
  vec3Normalize,
  vec3Sub,
} from "@effect-three/math/math";
import { computeVertexNormals } from "@effect-three/spatial/geometry";
import { cullBatchRanges, updateWorldMatrices } from "@effect-three/spatial/scene";
import { Number as EffNumber, Option, Predicate, Record as EffRecord } from "effect";

import type {
  BatchedMeshNode,
  BufferGeometry,
  LightDescriptor,
  Mat4,
  MaterialDescriptor,
  MeshNode,
  RenderBundleDescriptor,
  SceneNode,
  TextureDescriptor,
} from "#/types.ts";

import type { PixelReadRegion, SceneRenderInput } from "./scene-types.ts";

/** @hime5 effect-three.renderer.scene-utils.max-lights */
export const MAX_SCENE_LIGHTS = 4;

/** @hime5 effect-three.renderer.scene-utils.light-stride */
const LIGHT_VEC4_STRIDE = 4;

/** @hime5 effect-three.renderer.scene-utils.draw-item */
export interface SceneDrawItem {
  readonly geometry: BufferGeometry;
  readonly material: MaterialDescriptor;
  readonly modelMatrix: Mat4;
  readonly indexStart: number;
  readonly indexCount: number;
  readonly hasExplicitRange: boolean;
}

/** @hime5 effect-three.renderer.scene-utils.extracted-geometry */
export interface ExtractedGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly indexCount: number;
}

/** @hime5 effect-three.renderer.scene-utils.packed-lights */
export interface PackedLights {
  readonly ambient: readonly [number, number, number];
  readonly hemiSky: readonly [number, number, number];
  readonly hemiGround: readonly [number, number, number];
  readonly hemiDir: readonly [number, number, number];
  readonly hasHemi: number;
  readonly lightCount: number;
  readonly posType: Float32Array;
  readonly colorInt: Float32Array;
  readonly dirDecay: Float32Array;
  readonly spotParams: Float32Array;
}

/** @hime5 effect-three.renderer.scene-utils.clamped-region */
interface ClampedRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.renderer.scene-utils.visit-ctx */
type VisitContext = Readonly<{
  materials: Readonly<Record<string, MaterialDescriptor>>;
  frustum: ReturnType<typeof frustumFromProjection>;
}>;

const isMeshNode = (node: SceneNode): node is MeshNode =>
  node.kind === "mesh" || node.kind === "instanced-mesh" || node.kind === "skinned-mesh";

const isBatchedNode = (node: SceneNode): node is BatchedMeshNode => node.kind === "batched-mesh";

const meshDrawItems = (node: MeshNode, material: MaterialDescriptor): readonly SceneDrawItem[] => {
  if (node.kind === "instanced-mesh" && Predicate.isNotUndefined(node.instanceMatrices)) {
    const out: SceneDrawItem[] = [];
    for (const instMat of node.instanceMatrices) {
      out.push({
        geometry: node.geometry,
        material,
        modelMatrix: mat4Multiply(node.worldMatrix, instMat),
        indexStart: ZERO,
        indexCount: ZERO,
        hasExplicitRange: false,
      });
    }
    return out;
  }
  return [
    {
      geometry: node.geometry,
      material,
      modelMatrix: node.worldMatrix,
      indexStart: ZERO,
      indexCount: ZERO,
      hasExplicitRange: false,
    },
  ];
};

const maxMatrixAxisScale = (mat: Mat4): number => {
  const sx = Math.hypot(mat[ZERO], mat[ONE], mat[TWO]);
  const sy = Math.hypot(mat[FOUR], mat[FIVE], mat[SIX]);
  const sz = Math.hypot(mat[EIGHT], mat[NINE], mat[TEN]);
  return Math.max(sx, sy, sz);
};

const collectVisibleRanges = (
  ranges: readonly BatchedMeshNode["ranges"][number][],
): readonly BatchedMeshNode["ranges"][number][] => {
  const out: BatchedMeshNode["ranges"][number][] = [];
  for (const range of ranges) {
    if (range.visible) {
      out.push(range);
    }
  }
  return out;
};

const visibleBatchRanges = (
  node: BatchedMeshNode,
  frustum: ReturnType<typeof frustumFromProjection>,
): readonly BatchedMeshNode["ranges"][number][] => {
  if (!node.frustumCulled) {
    return collectVisibleRanges(node.ranges);
  }
  const scale = maxMatrixAxisScale(node.worldMatrix);
  const worldRanges: BatchedMeshNode["ranges"][number][] = [];
  for (const range of node.ranges) {
    worldRanges.push({
      ...range,
      boundingSphere: {
        center: vec3ApplyMat4(range.boundingSphere.center, node.worldMatrix),
        radius: range.boundingSphere.radius * scale,
      },
    });
  }
  return cullBatchRanges(worldRanges, frustum);
};

const batchedDrawItems = (
  node: BatchedMeshNode,
  material: MaterialDescriptor,
  ctx: VisitContext,
): readonly SceneDrawItem[] => {
  const out: SceneDrawItem[] = [];
  for (const range of visibleBatchRanges(node, ctx.frustum)) {
    out.push({
      geometry: node.geometry,
      material,
      modelMatrix: node.worldMatrix,
      indexStart: range.start,
      indexCount: range.count,
      hasExplicitRange: true,
    });
  }
  return out;
};

const nodeOwnDraws = (node: SceneNode, ctx: VisitContext): readonly SceneDrawItem[] => {
  if (isMeshNode(node)) {
    const mat = EffRecord.get(ctx.materials, node.materialId);
    if (Option.isSome(mat)) {
      return meshDrawItems(node, mat.value);
    }
  } else if (isBatchedNode(node)) {
    const mat = EffRecord.get(ctx.materials, node.materialId);
    if (Option.isSome(mat)) {
      return batchedDrawItems(node, mat.value, ctx);
    }
  }
  return [];
};

const visitSceneNode = (node: SceneNode, ctx: VisitContext): readonly SceneDrawItem[] => {
  if (!node.visible) {
    return [];
  }
  const out: SceneDrawItem[] = [...nodeOwnDraws(node, ctx)];
  for (const child of node.children) {
    out.push(...visitSceneNode(child, ctx));
  }
  return out;
};

export const collectSceneDrawItems = (input: SceneRenderInput): readonly SceneDrawItem[] => {
  const updated = updateWorldMatrices(input.scene);
  const viewProj = mat4Multiply(input.camera.projectionMatrix, input.camera.viewMatrix);
  const frustum = frustumFromProjection(viewProj, input.camera.depthMode);
  return visitSceneNode(updated, { materials: input.materials, frustum });
};

const toFloat32 = (data: ArrayLike<number>): Float32Array => {
  if (data instanceof Float32Array) {
    return data;
  }
  return Float32Array.from(data);
};

const buildFallbackNormals = (vertexCount: number): Float32Array => {
  const out = new Float32Array(vertexCount * THREE);
  for (let idx = ZERO; idx < vertexCount; idx += ONE) {
    out[idx * THREE + TWO] = ONE;
  }
  return out;
};

const buildIndices = (geometry: BufferGeometry, vertexCount: number): Uint32Array => {
  if (Option.isSome(geometry.index)) {
    const raw = geometry.index.value.array;
    if (raw instanceof Uint32Array) {
      return raw;
    }
    return Uint32Array.from(raw);
  }
  const seq = new Uint32Array(vertexCount);
  for (let idx = ZERO; idx < vertexCount; idx += ONE) {
    seq[idx] = idx;
  }
  return seq;
};

const resolveNormals = (geometry: BufferGeometry, vertexCount: number): Float32Array => {
  const normAttr = EffRecord.get(geometry.attributes, "normal");
  if (Option.isSome(normAttr)) {
    return toFloat32(normAttr.value.array);
  }
  return buildFallbackNormals(vertexCount);
};

const resolveUvs = (geometry: BufferGeometry, vertexCount: number): Float32Array => {
  const uvAttr = EffRecord.get(geometry.attributes, "uv");
  if (Option.isSome(uvAttr)) {
    return toFloat32(uvAttr.value.array);
  }
  return new Float32Array(vertexCount * TWO);
};

const emptyGeometryData = (): ExtractedGeometry => {
  const emptyF = new Float32Array(ZERO);
  return {
    positions: emptyF,
    normals: emptyF,
    uvs: emptyF,
    indices: new Uint32Array(ZERO),
    vertexCount: ZERO,
    indexCount: ZERO,
  };
};

export const extractGeometryData = (geometry: BufferGeometry): ExtractedGeometry => {
  let withNormals = geometry;
  if (Option.isNone(EffRecord.get(geometry.attributes, "normal"))) {
    withNormals = computeVertexNormals(geometry);
  }
  const posAttr = EffRecord.get(withNormals.attributes, "position");
  if (Option.isNone(posAttr)) {
    return emptyGeometryData();
  }
  const vertexCount = posAttr.value.count;
  const indices = buildIndices(withNormals, vertexCount);
  return {
    positions: toFloat32(posAttr.value.array),
    normals: resolveNormals(withNormals, vertexCount),
    uvs: resolveUvs(withNormals, vertexCount),
    indices,
    vertexCount,
    indexCount: indices.length,
  };
};

const packPointOrSpotLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  let kindCode = TWO;
  if (light.kind === "spot") {
    kindCode = THREE;
  }
  target.posType.set([light.position.x, light.position.y, light.position.zz, kindCode], off);
  const axis = vec3Normalize(vec3Sub(light.position, light.target));
  target.dirDecay.set([axis.x, axis.y, axis.zz, light.decay], off);
  const pen = EffNumber.clamp(light.penumbra, { minimum: ZERO, maximum: ONE });
  target.spotParams.set(
    [Math.cos(light.angle), Math.cos(light.angle * (ONE - pen)), ZERO, ZERO],
    off,
  );
};

const packDirectLightSlot = (state: PackedLights, light: LightDescriptor): PackedLights => {
  if (state.lightCount >= MAX_SCENE_LIGHTS) {
    return state;
  }
  const off = state.lightCount * LIGHT_VEC4_STRIDE;
  state.colorInt.set(
    [
      light.color.red * light.intensity,
      light.color.green * light.intensity,
      light.color.blue * light.intensity,
      light.distance,
    ],
    off,
  );
  if (light.kind === "directional") {
    const dir = vec3Normalize(vec3Sub(light.position, light.target));
    state.posType.set([dir.x, dir.y, dir.zz, ONE], off);
  } else {
    packPointOrSpotLight(state, light, off);
  }
  return { ...state, lightCount: state.lightCount + ONE };
};

const withHemiLight = (state: PackedLights, light: LightDescriptor): PackedLights => {
  const dir = vec3Normalize(light.position);
  return {
    ...state,
    hemiSky: [
      light.color.red * light.intensity,
      light.color.green * light.intensity,
      light.color.blue * light.intensity,
    ],
    hemiGround: [
      light.groundColor.red * light.intensity,
      light.groundColor.green * light.intensity,
      light.groundColor.blue * light.intensity,
    ],
    hemiDir: [dir.x, dir.y, dir.zz],
    hasHemi: ONE,
  };
};

const accumulateLight = (state: PackedLights, light: LightDescriptor): PackedLights => {
  if (light.kind === "ambient") {
    return {
      ...state,
      ambient: [
        state.ambient[ZERO] + light.color.red * light.intensity,
        state.ambient[ONE] + light.color.green * light.intensity,
        state.ambient[TWO] + light.color.blue * light.intensity,
      ],
    };
  }
  if (light.kind === "hemisphere") {
    return withHemiLight(state, light);
  }
  if (light.kind === "directional" || light.kind === "point" || light.kind === "spot") {
    return packDirectLightSlot(state, light);
  }
  return state;
};

export const packSceneLights = (lights: readonly LightDescriptor[] | undefined): PackedLights => {
  const bufSize = MAX_SCENE_LIGHTS * LIGHT_VEC4_STRIDE;
  let state: PackedLights = {
    ambient: [ZERO, ZERO, ZERO],
    hemiSky: [ZERO, ZERO, ZERO],
    hemiGround: [ZERO, ZERO, ZERO],
    hemiDir: [ZERO, ONE, ZERO],
    hasHemi: ZERO,
    lightCount: ZERO,
    posType: new Float32Array(bufSize),
    colorInt: new Float32Array(bufSize),
    dirDecay: new Float32Array(bufSize),
    spotParams: new Float32Array(bufSize),
  };
  for (const light of lights ?? []) {
    state = accumulateLight(state, light);
  }
  return state;
};

export const clampPixelRegion = (
  width: number,
  height: number,
  region: PixelReadRegion = {},
): ClampedRegion => {
  const rx = EffNumber.clamp(Math.trunc(region.x ?? ZERO), {
    minimum: ZERO,
    maximum: Math.max(ZERO, width - ONE),
  });
  const ry = EffNumber.clamp(Math.trunc(region.y ?? ZERO), {
    minimum: ZERO,
    maximum: Math.max(ZERO, height - ONE),
  });
  const maxW = Math.max(ONE, width - rx);
  const maxH = Math.max(ONE, height - ry);
  return {
    x: rx,
    y: ry,
    width: EffNumber.clamp(Math.trunc(region.width ?? maxW), { minimum: ONE, maximum: maxW }),
    height: EffNumber.clamp(Math.trunc(region.height ?? maxH), { minimum: ONE, maximum: maxH }),
  };
};

export const resolveAlbedoTexture = (
  textures: Readonly<Record<string, TextureDescriptor>> | undefined,
  materialId: string,
): Option.Option<TextureDescriptor> => {
  if (Predicate.isUndefined(textures)) {
    return Option.none();
  }
  const byMat = EffRecord.get(textures, materialId);
  if (Option.isSome(byMat)) {
    return byMat;
  }
  const byAlbedo = EffRecord.get(textures, "albedo");
  if (Option.isSome(byAlbedo)) {
    return byAlbedo;
  }
  return EffRecord.get(textures, "map");
};

export const float32ToRgbaBytes = (data: Float32Array): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(data.length));
  for (let idx = ZERO; idx < data.length; idx += ONE) {
    const val = EffNumber.clamp(data[idx] ?? ZERO, { minimum: ZERO, maximum: ONE });
    out[idx] = Math.round(val * BYTE_MAX);
  }
  return out;
};

export const countBundleInstances = (bundle: RenderBundleDescriptor): number => {
  let total = ZERO;
  for (const cmd of bundle.commands) {
    total += cmd.instanceCount;
  }
  return total;
};
