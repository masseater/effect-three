import { frustumFromProjection, mat4Multiply, vec3ApplyMat4 } from "@effect-three/math/math";
import {
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  LAST_OFFSET,
  NOTHING,
  NO_ITEMS,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { cullBatchRanges, layerTest, updateWorldMatrices } from "@effect-three/spatial/scene";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Predicate,
  Record as EffRecord,
  pipe,
} from "effect";

import { normalizeMaterialInput, normalizeTextureInput } from "#/renderer/targets/index.ts";
import type {
  Mat4,
  MaterialDescriptor,
  MaterialInput,
  SceneNode,
  TextureDescriptor,
  TextureInput,
} from "#/types.ts";

import type { BatchedMeshNode, MeshNode } from "./contract.ts";
import {
  collectMutableSceneDraws,
  coveredDraw,
  dressDraw,
  followsCasterRule,
  isMutableSceneGraph,
  normalizeCameraInput,
  overriddenBy,
  packMat4ListToFloat32,
  readDrawRangeFromGeom,
  readInstanceColor,
  resolveMutableMaterial,
  resolveTopology,
  shapeDraw,
  withGroupOrder,
} from "./scene-collect.ts";
import type { CasterRule, DrawRangeSlice, SceneDrawItem } from "./scene-collect.ts";
import { isViewArray, sightOf, sortDrawItems, splitSides } from "./scene-views.ts";
import type {
  DrawOrder,
  DrawRecordings,
  PixelReadRegion,
  SceneRenderInput,
} from "./scene-views.ts";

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
  readonly samples?: number;
  readonly cutsInHardware?: boolean;
  readonly order?: DrawOrder;
  readonly recordings?: DrawRecordings;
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
  if (mats.length === NO_ITEMS) {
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
  const instCount = Math.max(NOTHING, Math.trunc(node.geometry.instanceCount ?? WHOLE));
  if (instCount === NO_ITEMS) {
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
      center: node.center ?? { x: 0.5, y: 0.5 },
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
  const sx = Math.hypot(mat[X_OFFSET], mat[Y_OFFSET], mat[Z_OFFSET]);
  const sy = Math.hypot(mat[COLUMN_Y_ROW_X], mat[COLUMN_Y_ROW_Y], mat[COLUMN_Y_ROW_Z]);
  const sz = Math.hypot(mat[COLUMN_Z_ROW_X], mat[COLUMN_Z_ROW_Y], mat[COLUMN_Z_ROW_Z]);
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
  const first = ranges[X_OFFSET];
  if (Predicate.isUndefined(first)) {
    return [];
  }
  const slices: DrawRangeSlice[] = [];
  for (const range of ranges) {
    slices.push({
      start: range.start,
      count: range.count,
      instanceCount: Math.max(WHOLE, Math.trunc(range.instanceCount)),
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
      instanceCount: 1,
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
      groupOrder: 0,
      clipping: { unions: [], intersections: [] },
      recordings: Option.fromUndefinedOr(options.recordings),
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
    groupOrder: 0,
  });
};

const apartByBundle = (items: readonly SceneDrawItem[]): readonly (readonly SceneDrawItem[])[] => {
  const direct = {};
  const lists = new Map<object, SceneDrawItem[]>([[direct, []]]);
  for (const item of items) {
    lists.getOrInsertComputed(item.bundle ?? direct, () => []).push(item);
  }
  return [...lists.values()];
};

const backdropDraws = ({ backdrop }: SceneRenderInput): readonly SceneDrawItem[] => {
  if (Predicate.isUndefined(backdrop)) {
    return [];
  }
  return [backdrop];
};

const isShown = ({ material }: SceneDrawItem): boolean => material.visible;

const readyDraw = (item: SceneDrawItem): SceneDrawItem => shapeDraw(dressDraw(item));

const withLinearOutput = (item: SceneDrawItem): SceneDrawItem => ({
  ...item,
  material: { ...item.material, toneMapped: false },
});

const finishedBy =
  (output: NonNullable<SceneRenderInput["directOutput"]>) =>
  ({ material, ...item }: SceneDrawItem): SceneDrawItem => {
    const finishNode = Option.some(output(material.premultipliedAlpha));
    const hooks = { ...material.hooks, finishNode };
    return { ...item, material: { ...material, toneMapped: false, hooks } };
  };

const withOverride = (
  { scene, materials }: SceneRenderInput,
  items: readonly SceneDrawItem[],
): readonly SceneDrawItem[] => {
  if (!("overrideMaterial" in scene) || !Option.isOption(scene.overrideMaterial)) {
    return items;
  }
  return scene.overrideMaterial.pipe(
    Option.flatMap((raw) => resolveMutableMaterial(raw, materials)),
    Option.match({
      onNone: () => items,
      onSome: (override) => EffArray.map(overriddenBy(override))(items),
    }),
  );
};

const collectShownDraws = (
  input: SceneRenderInput,
  options: CollectDrawsOptions,
): readonly SceneDrawItem[] => {
  const shown = pipe(collectUnsortedDraws(input, options), EffArray.filter(isShown));
  if (Predicate.isNotUndefined(options.casters)) {
    return shown;
  }
  return withOverride(input, shown);
};

const withCoverage = (
  items: readonly SceneDrawItem[],
  { samples = WHOLE, cutsInHardware = false }: CollectDrawsOptions,
): readonly SceneDrawItem[] => {
  if (samples === WHOLE) {
    return items;
  }
  return EffArray.map(coveredDraw(cutsInHardware))(items);
};

export const collectSceneDrawItems = (
  input: SceneRenderInput,
  options: CollectDrawsOptions = {},
): readonly SceneDrawItem[] => {
  const { state } = normalizeCameraInput(input.camera);
  const lists = pipe(
    collectShownDraws(input, options),
    EffArray.map(readyDraw),
    apartByBundle,
    EffArray.map((items) => sortDrawItems(items, state, options.order)),
  );
  if (Predicate.isNotUndefined(options.casters)) {
    return EffArray.flatten(lists);
  }
  const sorted = [
    ...backdropDraws(input),
    ...EffArray.flatMap((items: readonly SceneDrawItem[]) =>
      splitSides(withCoverage(items, options)),
    )(lists),
  ];
  if (Predicate.isNotUndefined(input.directOutput)) {
    return EffArray.map(finishedBy(input.directOutput))(sorted);
  }
  if (options.linearOutput === true) {
    return EffArray.map(withLinearOutput)(sorted);
  }
  return sorted;
};

export const countDrawItemInstances = (draws: readonly SceneDrawItem[]): number => {
  let total = 0;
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

export const clampPixelRegion = (
  width: number,
  height: number,
  region: PixelReadRegion = {},
): ClampedRegion => {
  const rx = EffNumber.clamp(Math.trunc(region.x ?? NOTHING), {
    minimum: 0,
    maximum: Math.max(NOTHING, width - LAST_OFFSET),
  });
  const ry = EffNumber.clamp(Math.trunc(region.y ?? NOTHING), {
    minimum: 0,
    maximum: Math.max(NOTHING, height - LAST_OFFSET),
  });
  const maxW = Math.max(WHOLE, width - rx);
  const maxH = Math.max(WHOLE, height - ry);
  return {
    x: rx,
    y: ry,
    width: EffNumber.clamp(Math.trunc(region.width ?? maxW), { minimum: 1, maximum: maxW }),
    height: EffNumber.clamp(Math.trunc(region.height ?? maxH), { minimum: 1, maximum: maxH }),
  };
};

export const frameCopyRegion = (
  region: PixelReadRegion,
  from: Readonly<{ width: number; height: number }>,
  into: Readonly<{ width: number; height: number }>,
): ClampedRegion =>
  clampPixelRegion(from.width, from.height, {
    ...region,
    width: Math.min(region.width ?? into.width, into.width),
    height: Math.min(region.height ?? into.height, into.height),
  });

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
