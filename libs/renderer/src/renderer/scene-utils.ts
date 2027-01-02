import {
  EIGHT,
  FIVE,
  FOUR,
  HALF,
  NINE,
  ONE,
  SIX,
  TEN,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { frustumFromProjection, mat4Multiply, vec3ApplyMat4 } from "@effect-three/math/math";
import { computeVertexNormals } from "@effect-three/spatial/geometry";
import { cullBatchRanges, layerTest, updateWorldMatrices } from "@effect-three/spatial/scene";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Predicate,
  Record as EffRecord,
} from "effect";

import type {
  BatchedMeshNode,
  BufferGeometry,
  Mat4,
  MaterialDescriptor,
  MaterialInput,
  MeshNode,
  RenderBundleDescriptor,
  SceneNode,
  TextureDescriptor,
  TextureInput,
} from "#/types.ts";

import {
  collectMutableSceneDraws,
  followsCasterRule,
  isMutableSceneGraph,
  normalizeCameraInput,
  packMat4ListToFloat32,
  readDrawRangeFromGeom,
  readInstanceColor,
  resolveTopology,
  dressDraw,
  shapeDraw,
  withGroupOrder,
} from "./scene-collect.ts";
import type { CasterRule, DrawRangeSlice, SceneDrawItem } from "./scene-collect.ts";
import type { PixelReadRegion, SceneRenderInput } from "./scene-types.ts";
import { isViewArray, sightOf, sortDrawItems, splitSides } from "./scene-views.ts";
import { normalizeMaterialInput, normalizeTextureInput } from "./targets.ts";

export { NO_ENVIRONMENT, resolveEnvironment } from "./environment.ts";
export type { EnvironmentUniforms } from "./environment.ts";
export { isMirrored } from "./scene-collect.ts";
export type { SceneDrawItem } from "./scene-collect.ts";
export { SPRITE_CENTER } from "./scene-collect-helpers.ts";
export { lightLayoutFor } from "./scene-lights.ts";
export type { LightLayout } from "./scene-lights.ts";
export type { PackedLights } from "./scene-lights.ts";

/** @hime5 effect-three.renderer.scene-utils.extracted-geometry */
export interface ExtractedGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly indexCount: number;
}

/** @hime5 effect-three.renderer.scene-utils.clamped-region */
interface ClampedRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.renderer.scene-utils.collect-options */
export interface CollectDrawsOptions {
  readonly casters?: CasterRule;
  readonly layerMaskOverride?: number;
  readonly linearOutput?: boolean;
}

/** @hime5 effect-three.renderer.scene-utils.visit-ctx */
type VisitContext = Readonly<{
  materials: Readonly<Record<string, MaterialInput>>;
  frustum: Option.Option<ReturnType<typeof frustumFromProjection>>;
  layersMask: number;
  casters: CasterRule;
  groupOrder: number;
}>;

const isBatchedNode = (node: SceneNode): node is BatchedMeshNode => node.kind === "batched-mesh";

const isMeshNode = (node: SceneNode): node is MeshNode =>
  "geometry" in node && !isBatchedNode(node);

const buildInstancedNodeItem = (
  node: MeshNode,
  material: MaterialDescriptor,
  mats: readonly Mat4[],
): readonly SceneDrawItem[] => {
  if (mats.length === ZERO) {
    return [];
  }
  const range = readDrawRangeFromGeom(node.geometry);
  return [
    {
      geometry: node.geometry,
      material,
      modelMatrix: node.worldMatrix,
      indexStart: range.start,
      indexCount: range.count,
      hasExplicitRange: range.hasRange,
      instanceCount: mats.length,
      instanceMatrices: packMat4ListToFloat32(mats),
      ...readInstanceColor(node),
      topology: resolveTopology(node.kind, material),
      objectKind: node.kind,
      renderOrder: node.renderOrder,
      castShadow: node.castShadow,
      receiveShadow: node.receiveShadow,
      sourceObject: node,
    },
  ];
};

const meshDrawItems = (node: MeshNode, material: MaterialDescriptor): readonly SceneDrawItem[] => {
  if (node.kind === "instanced-mesh" && Predicate.isNotUndefined(node.instanceMatrices)) {
    return buildInstancedNodeItem(node, material, node.instanceMatrices);
  }
  const instCount = Math.max(ZERO, Math.trunc(node.geometry.instanceCount ?? ONE));
  if (instCount === ZERO) {
    return [];
  }
  const range = readDrawRangeFromGeom(node.geometry);
  return [
    {
      geometry: node.geometry,
      material,
      modelMatrix: node.worldMatrix,
      indexStart: range.start,
      indexCount: range.count,
      hasExplicitRange: range.hasRange,
      instanceCount: instCount,
      center: node.center ?? { x: HALF, y: HALF },
      topology: resolveTopology(node.kind, material),
      objectKind: node.kind,
      renderOrder: node.renderOrder,
      castShadow: node.castShadow,
      receiveShadow: node.receiveShadow,
      sourceObject: node,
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
  frustum: VisitContext["frustum"],
): readonly BatchedMeshNode["ranges"][number][] => {
  if (!node.frustumCulled || Option.isNone(frustum)) {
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
  return cullBatchRanges(worldRanges, frustum.value);
};

const batchedDrawItems = (
  node: BatchedMeshNode,
  material: MaterialDescriptor,
  ctx: VisitContext,
): readonly SceneDrawItem[] => {
  const ranges = visibleBatchRanges(node, ctx.frustum);
  const first = ranges[ZERO];
  if (Predicate.isUndefined(first)) {
    return [];
  }
  const slices: DrawRangeSlice[] = [];
  for (const range of ranges) {
    slices.push({
      start: range.start,
      count: range.count,
      instanceCount: Math.max(ONE, Math.trunc(range.instanceCount)),
    });
  }
  return [
    {
      geometry: node.geometry,
      material,
      modelMatrix: node.worldMatrix,
      indexStart: first.start,
      indexCount: first.count,
      hasExplicitRange: true,
      instanceCount: ONE,
      multiRanges: slices,
      topology: resolveTopology(node.kind, material),
      objectKind: node.kind,
      renderOrder: node.renderOrder,
      castShadow: node.castShadow,
      receiveShadow: node.receiveShadow,
      sourceObject: node,
    },
  ];
};

const resolveNodeMaterial = (
  ctx: VisitContext,
  materialId: string,
): Option.Option<MaterialDescriptor> =>
  EffRecord.get(ctx.materials, materialId).pipe(Option.map(normalizeMaterialInput));

const nodeOwnDraws = (node: SceneNode, ctx: VisitContext): readonly SceneDrawItem[] => {
  if (!layerTest(node.layers, ctx.layersMask) || !followsCasterRule(ctx.casters, node)) {
    return [];
  }
  if (isMeshNode(node)) {
    const mat = resolveNodeMaterial(ctx, node.materialId);
    if (Option.isSome(mat)) {
      return meshDrawItems(node, mat.value);
    }
  } else if (isBatchedNode(node)) {
    const mat = resolveNodeMaterial(ctx, node.materialId);
    if (Option.isSome(mat)) {
      return batchedDrawItems(node, mat.value, ctx);
    }
  }
  return [];
};

const enterGroup = (node: SceneNode, ctx: VisitContext): VisitContext => {
  if (node.kind !== "group" || !layerTest(node.layers, ctx.layersMask)) {
    return ctx;
  }
  return { ...ctx, groupOrder: node.renderOrder };
};

const visitSceneNode = (node: SceneNode, parent: VisitContext): readonly SceneDrawItem[] => {
  if (!node.visible) {
    return [];
  }
  const ctx = enterGroup(node, parent);
  const out = EffArray.map(withGroupOrder(ctx.groupOrder))(nodeOwnDraws(node, ctx));
  for (const child of node.children) {
    out.push(...visitSceneNode(child, ctx));
  }
  return out;
};

const collectUnsortedDraws = (
  input: SceneRenderInput,
  options: CollectDrawsOptions,
): readonly SceneDrawItem[] => {
  const camInfo = normalizeCameraInput(
    input.camera,
    options.layerMaskOverride ?? input.cameraLayers,
  );
  const casters = options.casters ?? "any";
  if (isMutableSceneGraph(input.scene)) {
    return collectMutableSceneDraws(input.scene, {
      materials: input.materials,
      camera: input.camera,
      layersMask: camInfo.layersMask,
      casters,
      sceneRoot: input.scene,
      frustum: sightOf(input.camera, options.casters),
      groupOrder: ZERO,
    });
  }
  const updated = updateWorldMatrices(input.scene);
  const viewProj = mat4Multiply(camInfo.state.projectionMatrix, camInfo.state.viewMatrix);
  let frustum: VisitContext["frustum"] = Option.none();
  if (!isViewArray(input.camera)) {
    frustum = Option.some(frustumFromProjection(viewProj, camInfo.state.depthMode));
  }
  return visitSceneNode(updated, {
    materials: input.materials,
    frustum,
    layersMask: camInfo.layersMask,
    casters,
    groupOrder: ZERO,
  });
};

const readyDraw = (item: SceneDrawItem): SceneDrawItem => shapeDraw(dressDraw(item));

const withLinearOutput = (item: SceneDrawItem): SceneDrawItem => ({
  ...item,
  material: { ...item.material, toneMapped: false },
});

export const collectSceneDrawItems = (
  input: SceneRenderInput,
  options: CollectDrawsOptions = {},
): readonly SceneDrawItem[] => {
  const { state } = normalizeCameraInput(input.camera);
  const ordered = sortDrawItems(
    EffArray.map(readyDraw)(collectUnsortedDraws(input, options)),
    state,
  );
  if (Predicate.isNotUndefined(options.casters)) {
    return ordered;
  }
  const sorted = splitSides(ordered);
  if (options.linearOutput === true) {
    return EffArray.map(withLinearOutput)(sorted);
  }
  return sorted;
};

export const countDrawItemInstances = (draws: readonly SceneDrawItem[]): number => {
  let total = ZERO;
  for (const item of draws) {
    if (Predicate.isNotUndefined(item.multiRanges)) {
      for (const slice of item.multiRanges) {
        total += slice.instanceCount;
      }
    } else {
      total += item.instanceCount;
    }
  }
  return total;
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
  textures: Readonly<Record<string, TextureInput>> | undefined,
  materialId: string,
): Option.Option<TextureDescriptor> => {
  if (Predicate.isUndefined(textures)) {
    return Option.none();
  }
  const byMat = EffRecord.get(textures, materialId);
  if (Option.isSome(byMat)) {
    return Option.some(normalizeTextureInput(byMat.value));
  }
  const byAlbedo = EffRecord.get(textures, "albedo");
  if (Option.isSome(byAlbedo)) {
    return Option.some(normalizeTextureInput(byAlbedo.value));
  }
  return EffRecord.get(textures, "map").pipe(Option.map(normalizeTextureInput));
};

export const countBundleInstances = (bundle: RenderBundleDescriptor): number => {
  let total = ZERO;
  for (const cmd of bundle.commands) {
    total += cmd.instanceCount;
  }
  return total;
};
