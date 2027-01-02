import { MAT4_SIZE, MIDPOINT, NOTHING, NO_ITEMS, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord, flow } from "effect";

import { isMutableCamera } from "#/camera/index.ts";
import type { BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";
import {
  followsCasterRule,
  isNodeProbe,
  readWorldMatrixOfNode,
} from "#/renderer/scene-input/index.ts";
import type {
  DrawRangeSlice,
  MutableNodeProbe,
  MutableVisitContext,
  SceneDrawItem,
} from "#/renderer/scene-input/index.ts";
import { normalizeMaterialInput } from "#/renderer/targets/index.ts";
import type { CameraInput, MaterialDescriptor, MaterialInput, MutableObject3D } from "#/types.ts";

import { isMarkKind, resolveTopology } from "./draw-shapes.ts";
import {
  enrichAttrWithLive,
  extractGeometryDescriptor,
  isDescriptorCarrier,
} from "./live-geometry.ts";
import { asNumberOr, enterGroup, isOnLayers, recordedDraws } from "./recorded-draws.ts";
import type { DrawSource } from "./recorded-draws.ts";

export { coveredDraw, dressDraw } from "./draw-traits.ts";
export { overriddenBy } from "./override-material.ts";
export {
  followsCasterRule,
  isMutableSceneGraph,
  normalizeCameraInput,
  packMat4ListToFloat32,
} from "#/renderer/scene-input/index.ts";
export { resolveTopology, shapeDraw } from "./draw-shapes.ts";
export type { BufferGeometry } from "#/renderer/contract.ts";
export type { CasterRule, DrawRangeSlice, SceneDrawItem } from "#/renderer/scene-input/index.ts";

const isMaterialDescriptorObj = Predicate.compose(
  Predicate.isObject,
  (val): val is MaterialDescriptor & typeof val =>
    "kind" in val && "hooks" in val && "depthFunc" in val,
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

const asStringOr = (val: unknown, fallback: string): string => {
  if (Predicate.isString(val)) {
    return val;
  }
  return fallback;
};

const drawableCount = ({ index, attributes }: BufferGeometry): number =>
  index.pipe(
    Option.orElse(() => EffRecord.get(attributes, "position")),
    Option.match({ onNone: () => NOTHING, onSome: ({ count }) => count }),
  );

export const readDrawRangeFromGeom = (
  geometry: BufferGeometry,
): Readonly<{ start: number; count: number; hasRange: boolean }> => {
  const { start, count } = geometry.drawRange ?? {
    start: 0,
    count: Number.POSITIVE_INFINITY,
  };
  const first = Math.max(NOTHING, Math.trunc(start));
  if (first === NOTHING && !Number.isFinite(count)) {
    return { start: 0, count: 0, hasRange: false };
  }
  const last = Math.min(start + count, drawableCount(geometry));
  return { start: first, count: Math.max(NOTHING, Math.trunc(last - first)), hasRange: true };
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
  isOnLayers(node, ctx) &&
  followsCasterRule(ctx.casters, node) &&
  isDrawableMutableNode(node) &&
  !isCulledAway(node, ctx);

export const withGroupOrder =
  (groupOrder: number) =>
  (item: SceneDrawItem): SceneDrawItem => ({ ...item, groupOrder });

const childrenOf = ({ children }: MutableNodeProbe): readonly unknown[] => {
  if (EffArray.isArray(children)) {
    return children;
  }
  return [];
};

const mutableDraws = ({ node, ctx }: DrawSource): readonly SceneDrawItem[] => {
  const { groupOrder, clipping } = ctx;
  return EffArray.map((item: SceneDrawItem) => ({ ...item, groupOrder, clipping }))(
    buildMutableMeshDraw(node, ctx),
  );
};

/** @hime5 effect-three.renderer.scene-collect.visitor */
interface NodeVisitor<TFound> {
  readonly own: (source: DrawSource) => readonly TFound[];
  readonly whole: (source: DrawSource) => Option.Option<readonly TFound[]>;
}

const visitNode = <TFound>(
  rawNode: unknown,
  parent: MutableVisitContext,
  visitor: NodeVisitor<TFound>,
): readonly TFound[] => {
  if (!isNodeProbe(rawNode) || rawNode.visible === false) {
    return [];
  }
  const source = { node: rawNode, ctx: enterGroup(rawNode, parent) };
  invokeNodeLifecycle(rawNode, source.ctx);
  return Option.getOrElse(visitor.whole(source), () => {
    const out = [...visitor.own(source)];
    for (const child of childrenOf(rawNode)) {
      out.push(...visitNode(child, source.ctx, visitor));
    }
    return out;
  });
};

const ownSource = (source: DrawSource): readonly DrawSource[] => {
  if (shouldEmitMutableNode(source.node, source.ctx)) {
    return [source];
  }
  return [];
};

const sourcesWithin = ({ node, ctx }: DrawSource): readonly DrawSource[] =>
  EffArray.flatMap((child: unknown) =>
    visitNode(child, ctx, { own: ownSource, whole: () => Option.none() }),
  )(childrenOf(node));

const visitMutableNode = (root: unknown, ctx: MutableVisitContext): readonly SceneDrawItem[] =>
  visitNode(root, ctx, {
    own: flow(ownSource, EffArray.flatMap(mutableDraws)),
    whole: recordedDraws({ sources: sourcesWithin, draw: mutableDraws }),
  });

export const collectMutableSceneDraws = (
  root: MutableObject3D,
  ctx: MutableVisitContext,
): readonly SceneDrawItem[] => {
  root.updateMatrixWorld(false);
  return visitMutableNode(root, ctx);
};
