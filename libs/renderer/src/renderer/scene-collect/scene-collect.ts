import { mat4Identity } from "@effect-three/math/math";
import { MAT4_SIZE, MIDPOINT, NOTHING, NO_ITEMS, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { layerTest } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import { isMutableCamera } from "#/camera/index.ts";
import type { BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";
import { float32ToMat4, followsCasterRule, isNodeProbe } from "#/renderer/scene-input/index.ts";
import type {
  DrawRangeSlice,
  MutableNodeProbe,
  MutableVisitContext,
  SceneDrawItem,
} from "#/renderer/scene-input/index.ts";
import { normalizeMaterialInput } from "#/renderer/targets/index.ts";
import type {
  CameraInput,
  Mat4,
  MaterialDescriptor,
  MaterialInput,
  MutableObject3D,
} from "#/types.ts";

import { isMarkKind, resolveTopology } from "./draw-shapes.ts";

export { dressDraw } from "./draw-traits.ts";
export {
  followsCasterRule,
  isMutableSceneGraph,
  normalizeCameraInput,
  packMat4ListToFloat32,
} from "#/renderer/scene-input/index.ts";
export { resolveTopology, shapeDraw } from "./draw-shapes.ts";
export type { BufferGeometry } from "#/renderer/contract.ts";
export type { CasterRule, DrawRangeSlice, SceneDrawItem } from "#/renderer/scene-input/index.ts";

/** @hime5 effect-three.renderer.scene-collect.descriptor-carrier */
interface DescriptorCarrier {
  readonly toDescriptor: () => unknown;
}

const isDescriptorCarrier = Predicate.compose(
  Predicate.isObject,
  (val): val is DescriptorCarrier & typeof val => Predicate.isFunction(val["toDescriptor"]),
);

const isMaterialDescriptorObj = Predicate.compose(
  Predicate.isObject,
  (val): val is MaterialDescriptor & typeof val =>
    "kind" in val && "hooks" in val && "depthFunc" in val,
);

const isBufferGeometryObj = Predicate.compose(
  Predicate.isObject,
  (val): val is BufferGeometry & typeof val =>
    "attributes" in val && "index" in val && "groups" in val,
);

export const resolveMutableMaterial = (
  rawMat: unknown,
  materials: Readonly<Record<string, MaterialInput>>,
): Option.Option<MaterialDescriptor> => {
  if (Predicate.isString(rawMat)) {
    return EffRecord.get(materials, rawMat).pipe(Option.map(normalizeMaterialInput));
  }
  if (isMaterialDescriptorObj(rawMat)) {
    return Option.some(rawMat);
  }
  if (isDescriptorCarrier(rawMat)) {
    const desc = rawMat.toDescriptor();
    if (isMaterialDescriptorObj(desc)) {
      return Option.some(desc);
    }
  }
  return Option.none();
};

const enrichAttrWithLive = (
  attr: BufferGeometry["attributes"][string],
  live: Readonly<Record<string, unknown>>,
): BufferGeometry["attributes"][string] => {
  const { version, updateRanges } = live;
  const extra: Record<string, unknown> = {};
  if (Predicate.isNumber(version)) {
    extra["version"] = version;
  }
  if (EffArray.isArray(updateRanges)) {
    extra["updateRanges"] = updateRanges;
  }
  return { ...attr, ...extra };
};

const attachLiveAttrMeta = (
  descAttrs: BufferGeometry["attributes"],
  liveMap: unknown,
): BufferGeometry["attributes"] => {
  if (!Predicate.isObject(liveMap)) {
    return descAttrs;
  }
  const next: Record<string, BufferGeometry["attributes"][string]> = { ...descAttrs };
  for (const [name, attr] of EffRecord.toEntries(descAttrs)) {
    const live = liveMap[name];
    if (Predicate.isObject(live)) {
      next[name] = enrichAttrWithLive(attr, live);
    }
  }
  return next;
};

const enrichMutableGeomDescriptor = (
  desc: BufferGeometry,
  rawGeom: Readonly<{ attributes: unknown; extraAttributes: unknown }>,
): BufferGeometry => {
  const attrs = attachLiveAttrMeta(desc.attributes, rawGeom.attributes);
  if (Predicate.isUndefined(desc.extraAttributes)) {
    return { ...desc, attributes: attrs };
  }
  const extras = attachLiveAttrMeta(desc.extraAttributes, rawGeom.extraAttributes);
  return { ...desc, attributes: attrs, extraAttributes: extras };
};

const extractGeometryDescriptor = (
  rawGeom: unknown,
): Option.Option<Readonly<{ geom: BufferGeometry; cacheKey: object }>> => {
  if (isDescriptorCarrier(rawGeom)) {
    const desc = rawGeom.toDescriptor();
    if (isBufferGeometryObj(desc) && Predicate.isObject(rawGeom)) {
      return Option.some({
        geom: enrichMutableGeomDescriptor(desc, {
          attributes: rawGeom["attributes"],
          extraAttributes: rawGeom["extraAttributes"],
        }),
        cacheKey: rawGeom,
      });
    }
  }
  if (isBufferGeometryObj(rawGeom)) {
    return Option.some({ geom: rawGeom, cacheKey: rawGeom });
  }
  return Option.none();
};

const readNodeLayerMask = (node: MutableNodeProbe): number => {
  const { layers } = node;
  if (Predicate.isNumber(layers)) {
    return layers;
  }
  if (Predicate.isObject(layers) && Predicate.isNumber(layers["mask"])) {
    return layers["mask"];
  }
  return WHOLE;
};

const readWorldMatrixOfNode = (node: MutableNodeProbe): Mat4 => {
  const { matrixWorld } = node;
  if (Predicate.isObject(matrixWorld) && matrixWorld["elements"] instanceof Float32Array) {
    return float32ToMat4(matrixWorld["elements"]);
  }
  return mat4Identity();
};

const asNumberOr = (val: unknown, fallback: number): number => {
  if (Predicate.isNumber(val)) {
    return val;
  }
  return fallback;
};

const asStringOr = (val: unknown, fallback: string): string => {
  if (Predicate.isString(val)) {
    return val;
  }
  return fallback;
};

export const readDrawRangeFromGeom = (
  geometry: BufferGeometry,
): Readonly<{ start: number; count: number; hasRange: boolean }> => {
  if (Predicate.isNotUndefined(geometry.drawRange) && Number.isFinite(geometry.drawRange.count)) {
    return {
      start: Math.max(NOTHING, Math.trunc(geometry.drawRange.start)),
      count: Math.max(NOTHING, Math.trunc(geometry.drawRange.count)),
      hasRange: true,
    };
  }
  return { start: 0, count: 0, hasRange: false };
};

const readInstanceCount = (geometry: BufferGeometry, { count }: MutableNodeProbe): number => {
  if (Predicate.isNotUndefined(geometry.instanceCount) && Number.isFinite(geometry.instanceCount)) {
    return Math.max(NOTHING, Math.trunc(geometry.instanceCount));
  }
  return Math.max(NOTHING, Math.trunc(asNumberOr(count, WHOLE)));
};

const isBeforeRenderFn = Predicate.compose(
  Predicate.isFunction,
  (val): val is (renderer: unknown, scene: unknown, camera: unknown) => void =>
    val.length >= NO_ITEMS,
);

const invokeNodeLifecycle = (
  node: MutableNodeProbe,
  ctx: MutableVisitContext,
): MutableNodeProbe => {
  if (node.isLod === true && isMutableCamera(ctx.camera) && Predicate.isFunction(node.update)) {
    node.update(ctx.camera);
  }
  if (Predicate.isFunction(node.getBeforeRender)) {
    const hookOpt = node.getBeforeRender();
    if (Option.isOption(hookOpt) && Option.isSome(hookOpt) && isBeforeRenderFn(hookOpt.value)) {
      hookOpt.value(Option.getOrUndefined(Option.none()), ctx.sceneRoot, ctx.camera);
    }
  }
  return node;
};

const extractRawRanges = (node: MutableNodeProbe, camera: CameraInput): readonly unknown[] => {
  if (Predicate.isFunction(node.resolveRanges) && isMutableCamera(camera)) {
    const resolved = node.resolveRanges(camera);
    if (EffArray.isArray(resolved)) {
      return resolved;
    }
  }
  if (EffArray.isArray(node.ranges)) {
    return node.ranges;
  }
  return [];
};

const parseRangeSlice = (item: unknown): Option.Option<DrawRangeSlice> => {
  if (!Predicate.isObject(item) || item["visible"] === false) {
    return Option.none();
  }
  const { start, count, instanceCount } = item;
  if (!Predicate.isNumber(start) || !Predicate.isNumber(count)) {
    return Option.none();
  }
  const rawInst = asNumberOr(instanceCount, WHOLE);
  return Option.some({
    start: Math.max(NOTHING, Math.trunc(start)),
    count: Math.max(NOTHING, Math.trunc(count)),
    instanceCount: Math.max(WHOLE, Math.trunc(rawInst)),
  });
};

const buildMultiDrawItem = (
  node: MutableNodeProbe,
  spec: Readonly<{ geom: BufferGeometry; cacheKey: object; material: MaterialDescriptor }>,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  const slices: DrawRangeSlice[] = [];
  for (const item of extractRawRanges(node, ctx.camera)) {
    const parsed = parseRangeSlice(item);
    if (Option.isSome(parsed)) {
      slices.push(parsed.value);
    }
  }
  const first = slices[X_OFFSET];
  if (Predicate.isUndefined(first)) {
    return [];
  }
  return [
    {
      geometry: spec.geom,
      geometryKey: spec.cacheKey,
      material: spec.material,
      modelMatrix: readWorldMatrixOfNode(node),
      indexStart: first.start,
      indexCount: first.count,
      hasExplicitRange: true,
      instanceCount: 1,
      multiRanges: slices,
      topology: resolveTopology("batched-mesh", spec.material),
      objectKind: "batched-mesh",
      renderOrder: asNumberOr(node.renderOrder, NOTHING),
      castShadow: node.castShadow === true,
      receiveShadow: node.receiveShadow === true,
      sourceObject: node,
    },
  ];
};

const readInstanceMatrixSlice = (node: MutableNodeProbe, count: number): Float32Array => {
  const { instanceMatrix } = node;
  if (Predicate.isObject(instanceMatrix) && instanceMatrix["array"] instanceof Float32Array) {
    return instanceMatrix["array"].subarray(NOTHING, count * MAT4_SIZE);
  }
  return new Float32Array(count * MAT4_SIZE);
};

const isAttribute = Predicate.compose(
  Predicate.isObject,
  (val): val is BufferAttribute & typeof val =>
    "array" in val && "itemSize" in val && "normalized" in val,
);

export const readInstanceColor = ({
  instanceColor,
}: MutableNodeProbe): Pick<SceneDrawItem, "instanceColor"> => {
  if (!isAttribute(instanceColor)) {
    return {};
  }
  const { array, itemSize, normalized, count, usage } = instanceColor;
  const attribute = enrichAttrWithLive(
    { array, itemSize, normalized, count, usage, stepMode: "instance" },
    { ...instanceColor },
  );
  return { instanceColor: { source: instanceColor, attribute } };
};

const readCenter = ({ center }: MutableNodeProbe): Pick<SceneDrawItem, "center"> => {
  if (!Predicate.isObject(center)) {
    return {};
  }
  return { center: { x: asNumberOr(center["x"], MIDPOINT), y: asNumberOr(center["y"], MIDPOINT) } };
};

const buildSingleMutableDraw = (
  node: MutableNodeProbe,
  spec: Readonly<{
    geom: BufferGeometry;
    cacheKey: object;
    material: MaterialDescriptor;
    instanceCount: number;
    defaultKind: string;
    instanceMatrices?: Float32Array;
  }>,
): readonly SceneDrawItem[] => {
  if (spec.instanceCount === NO_ITEMS) {
    return [];
  }
  const range = readDrawRangeFromGeom(spec.geom);
  const objectKind = asStringOr(node.kind, spec.defaultKind);
  const base: SceneDrawItem = {
    ...readCenter(node),
    ...readInstanceColor(node),
    geometry: spec.geom,
    geometryKey: spec.cacheKey,
    material: spec.material,
    modelMatrix: readWorldMatrixOfNode(node),
    indexStart: range.start,
    indexCount: range.count,
    hasExplicitRange: range.hasRange,
    instanceCount: spec.instanceCount,
    topology: resolveTopology(objectKind, spec.material),
    objectKind,
    renderOrder: asNumberOr(node.renderOrder, NOTHING),
    castShadow: node.castShadow === true,
    receiveShadow: node.receiveShadow === true,
    sourceObject: node,
  };
  if (Predicate.isNotUndefined(spec.instanceMatrices)) {
    return [{ ...base, instanceMatrices: spec.instanceMatrices }];
  }
  return [base];
};

const dispatchMutableMeshKind = (
  node: MutableNodeProbe,
  spec: Readonly<{ geom: BufferGeometry; cacheKey: object; material: MaterialDescriptor }>,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  if (node.isMultiDrawMesh === true) {
    return buildMultiDrawItem(node, spec, ctx);
  }
  if (node.isInstancedMesh === true) {
    const count = Math.max(NOTHING, Math.trunc(asNumberOr(node.count, NOTHING)));
    return buildSingleMutableDraw(node, {
      ...spec,
      instanceCount: count,
      defaultKind: "instanced-mesh",
      instanceMatrices: readInstanceMatrixSlice(node, count),
    });
  }
  return buildSingleMutableDraw(node, {
    ...spec,
    instanceCount: readInstanceCount(spec.geom, node),
    defaultKind: "mesh",
  });
};

const clipToGroup = (
  item: SceneDrawItem,
  group: BufferGeometry["groups"][number],
): SceneDrawItem => {
  let end = group.start + group.count;
  if (item.hasExplicitRange) {
    end = Math.min(end, item.indexStart + item.indexCount);
  }
  const indexStart = Math.max(item.indexStart, group.start);
  return {
    ...item,
    indexStart,
    indexCount: Math.max(NOTHING, end - indexStart),
    hasExplicitRange: true,
  };
};

const buildGroupedDraws = (
  node: MutableNodeProbe,
  spec: Readonly<{ geom: BufferGeometry; cacheKey: object; list: readonly unknown[] }>,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  const out: SceneDrawItem[] = [];
  for (const group of spec.geom.groups) {
    const material = resolveMutableMaterial(spec.list[group.materialIndex], ctx.materials);
    if (Option.isSome(material)) {
      const drawn = dispatchMutableMeshKind(node, { ...spec, material: material.value }, ctx);
      out.push(...EffArray.map((item: SceneDrawItem) => clipToGroup(item, group))(drawn));
    }
  }
  return out;
};

const buildMutableMeshDraw = (
  node: MutableNodeProbe,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  const geometry = extractGeometryDescriptor(node.geometry);
  if (Option.isNone(geometry)) {
    return [];
  }
  if (EffArray.isArray(node.material)) {
    return buildGroupedDraws(node, { ...geometry.value, list: node.material }, ctx);
  }
  return Option.match(resolveMutableMaterial(node.material, ctx.materials), {
    onNone: () => [],
    onSome: (material) => dispatchMutableMeshKind(node, { ...geometry.value, material }, ctx),
  });
};

const isDrawableMutableNode = (node: MutableNodeProbe): boolean =>
  node.isMesh === true ||
  isMarkKind(node.kind) ||
  node.isInstancedMesh === true ||
  node.isMultiDrawMesh === true;

const isCulledAway = (node: MutableNodeProbe, { frustum }: MutableVisitContext): boolean =>
  node.frustumCulled === true &&
  Option.isSome(frustum) &&
  Predicate.isFunction(node.intersectsFrustum) &&
  node.intersectsFrustum(frustum.value) === false;

const shouldEmitMutableNode = (node: MutableNodeProbe, ctx: MutableVisitContext): boolean =>
  layerTest(readNodeLayerMask(node), ctx.layersMask) &&
  followsCasterRule(ctx.casters, node) &&
  isDrawableMutableNode(node) &&
  !isCulledAway(node, ctx);

const enterGroup = (node: MutableNodeProbe, ctx: MutableVisitContext): MutableVisitContext => {
  if (node.isGroup !== true || !layerTest(readNodeLayerMask(node), ctx.layersMask)) {
    return ctx;
  }
  return { ...ctx, groupOrder: asNumberOr(node.renderOrder, NOTHING) };
};

export const withGroupOrder =
  (groupOrder: number) =>
  (item: SceneDrawItem): SceneDrawItem => ({ ...item, groupOrder });

const ownMutableDraws = (
  node: MutableNodeProbe,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  if (!shouldEmitMutableNode(node, ctx)) {
    return [];
  }
  return EffArray.map(withGroupOrder(ctx.groupOrder))(buildMutableMeshDraw(node, ctx));
};

const visitMutableNode = (
  rawNode: unknown,
  parent: MutableVisitContext,
): readonly SceneDrawItem[] => {
  if (!isNodeProbe(rawNode) || rawNode.visible === false) {
    return [];
  }
  const ctx = enterGroup(rawNode, parent);
  invokeNodeLifecycle(rawNode, ctx);
  const out = [...ownMutableDraws(rawNode, ctx)];
  if (EffArray.isArray(rawNode.children)) {
    for (const child of rawNode.children) {
      out.push(...visitMutableNode(child, ctx));
    }
  }
  return out;
};

export const collectMutableSceneDraws = (
  root: MutableObject3D,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  root.updateMatrixWorld(false);
  return visitMutableNode(root, ctx);
};
