import {
  frustumIntersectsSphere,
  mat4Compose,
  mat4Identity,
  mat4Invert,
  mat4Multiply,
  quatIdentity,
  vec3,
} from "@effect-three/math/math";
import { NOTHING, PAIR_SIZE, SQUARED, STEP, WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";
import type { Option } from "effect";

import { spriteGeometry } from "#/geometry/index.ts";
import type {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Mat4,
  Quat,
  SceneNodeKind,
  Sphere,
  Vec3,
} from "#/types.ts";

import type { Frustum } from "./frustum.ts";

/** @hime5 effect-three.scene.nodes.layer-mask */
export type LayerMask = number;

/** @hime5 effect-three.scene.nodes.max-layer-bits */
const MAX_LAYER_BITS = 32;

export const layerMaskOf = (layer: number): LayerMask => SQUARED ** layer;

export const layerTest = (first: LayerMask, second: LayerMask): boolean => {
  for (let bit = 0; bit < MAX_LAYER_BITS; bit += STEP) {
    const unit = SQUARED ** bit;
    const hasFirst = Math.floor(first / unit) % PAIR_SIZE !== NOTHING;
    const hasSecond = Math.floor(second / unit) % PAIR_SIZE !== NOTHING;
    if (hasFirst && hasSecond) {
      return true;
    }
  }
  return false;
};

/** @hime5 effect-three.scene.nodes.base-node */
export interface SceneNode {
  readonly id: string;
  readonly kind: SceneNodeKind;
  readonly name: string;
  readonly visible: boolean;
  readonly layers: LayerMask;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly frustumCulled: boolean;
  readonly renderOrder: number;
  readonly position: Vec3;
  readonly quaternion: Quat;
  readonly scale: Vec3;
  readonly localMatrix: Mat4;
  readonly worldMatrix: Mat4;
  readonly children: readonly SceneNode[];
}

/** @hime5 effect-three.scene.nodes.batch-range */
export interface BatchDrawRange {
  readonly id: string;
  readonly start: number;
  readonly count: number;
  readonly instanceCount: number;
  readonly boundingSphere: Sphere;
  readonly visible: boolean;
}

/** @hime5 effect-three.scene.nodes.batched-mesh */
export interface BatchedMeshNode extends SceneNode {
  readonly kind: "batched-mesh";
  readonly geometry: BufferGeometry;
  readonly materialId: string;
  readonly maxDraws: number;
  readonly ranges: readonly BatchDrawRange[];
}

/** @hime5 effect-three.scene.nodes.skeleton */
export interface Skeleton {
  readonly bones: readonly SceneNode[];
  readonly boneInverses: readonly Mat4[];
}

/** @hime5 effect-three.scene.nodes.mesh-node */
export interface MeshNode extends SceneNode {
  readonly kind: Exclude<
    SceneNodeKind,
    "object" | "scene" | "group" | "batched-mesh" | "bone" | "lod" | "light" | "line2"
  >;
  readonly geometry: BufferGeometry;
  readonly materialId: string;
  readonly instanceMatrices?: readonly Mat4[];
  readonly instanceColor?: BufferAttribute;
  readonly skeleton?: Skeleton;
  readonly center?: Readonly<{ x: number; y: number }>;
}

/** @hime5 effect-three.scene.nodes.scene-options */
export interface SceneNodeOptions {
  readonly id: string;
  readonly name?: string;
  readonly visible?: boolean;
  readonly layers?: LayerMask;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly frustumCulled?: boolean;
  readonly renderOrder?: number;
  readonly position?: Vec3;
  readonly quaternion?: Quat;
  readonly scale?: Vec3;
  readonly children?: readonly SceneNode[];
}

/** @hime5 effect-three.scene.nodes.defaults */
const NODE_DEFAULTS = {
  visible: true,
  layers: 1,
  castShadow: false,
  receiveShadow: false,
  frustumCulled: true,
  renderOrder: 0,
  position: vec3(),
  quaternion: quatIdentity(),
  scale: vec3(WHOLE, WHOLE, WHOLE),
  children: [] as readonly SceneNode[],
};

const makeBase = (kind: SceneNodeKind, options: SceneNodeOptions): SceneNode => {
  const merged = { ...NODE_DEFAULTS, ...options };
  const localMatrix = mat4Compose(merged.position, merged.quaternion, merged.scale);
  return {
    id: options.id,
    kind,
    name: options.name ?? options.id,
    visible: merged.visible,
    layers: merged.layers,
    castShadow: merged.castShadow,
    receiveShadow: merged.receiveShadow,
    frustumCulled: merged.frustumCulled,
    renderOrder: merged.renderOrder,
    position: merged.position,
    quaternion: merged.quaternion,
    scale: merged.scale,
    localMatrix,
    worldMatrix: localMatrix,
    children: merged.children,
  };
};

export const object3D = (options: SceneNodeOptions): SceneNode => makeBase("object", options);

export const sceneNode = (options: SceneNodeOptions): SceneNode => makeBase("scene", options);

export const groupNode = (options: SceneNodeOptions): SceneNode => makeBase("group", options);

export const boneNode = (options: SceneNodeOptions): SceneNode => makeBase("bone", options);

export const meshNode = (
  options: SceneNodeOptions & Readonly<{ geometry: BufferGeometry; materialId: string }>,
): MeshNode => ({
  ...makeBase("mesh", options),
  kind: "mesh",
  geometry: options.geometry,
  materialId: options.materialId,
});

/** @hime5 effect-three.scene.nodes.drawn-options */
interface DrawnNodeOptions extends SceneNodeOptions {
  readonly geometry: BufferGeometry;
  readonly materialId: string;
}

const drawnNode = (kind: MeshNode["kind"], options: DrawnNodeOptions): MeshNode => ({
  ...makeBase(kind, options),
  kind,
  geometry: options.geometry,
  materialId: options.materialId,
});

export const lineNode = (options: DrawnNodeOptions): MeshNode => drawnNode("line", options);

export const lineSegmentsNode = (options: DrawnNodeOptions): MeshNode =>
  drawnNode("line-segments", options);

export const lineLoopNode = (options: DrawnNodeOptions): MeshNode =>
  drawnNode("line-loop", options);

export const pointsNode = (options: DrawnNodeOptions): MeshNode => drawnNode("points", options);

export const spriteNode = (
  options: Omit<DrawnNodeOptions, "geometry"> &
    Readonly<{ center?: MeshNode["center"]; count?: number }>,
): MeshNode => {
  const geometry = { ...spriteGeometry(), instanceCount: options.count ?? WHOLE };
  const node = drawnNode("sprite", { ...options, geometry });
  return { ...node, center: options.center ?? { x: 0.5, y: 0.5 } };
};

const withInstanceColor = ({
  instanceColor,
}: Pick<MeshNode, "instanceColor">): Pick<MeshNode, "instanceColor"> => {
  if (Predicate.isUndefined(instanceColor)) {
    return {};
  }
  return { instanceColor };
};

export const instancedMeshNode = (
  options: SceneNodeOptions &
    Readonly<{
      geometry: BufferGeometry;
      materialId: string;
      instanceMatrices: readonly Mat4[];
      instanceColor?: BufferAttribute;
    }>,
): MeshNode => ({
  ...makeBase("instanced-mesh", options),
  kind: "instanced-mesh",
  geometry: options.geometry,
  materialId: options.materialId,
  instanceMatrices: options.instanceMatrices,
  ...withInstanceColor(options),
});

export const batchedMeshNode = (
  options: SceneNodeOptions &
    Readonly<{
      geometry: BufferGeometry;
      materialId: string;
      maxDraws: number;
      ranges: readonly BatchDrawRange[];
    }>,
): BatchedMeshNode => ({
  ...makeBase("batched-mesh", options),
  kind: "batched-mesh",
  geometry: options.geometry,
  materialId: options.materialId,
  maxDraws: options.maxDraws,
  ranges: options.ranges,
});

export const cullBatchRanges = (
  ranges: readonly BatchDrawRange[],
  frustum: Frustum,
): readonly BatchDrawRange[] => {
  const visible: BatchDrawRange[] = [];
  for (const range of ranges) {
    if (range.visible && frustumIntersectsSphere(frustum, range.boundingSphere)) {
      visible.push(range);
    }
  }
  return visible;
};

export const skeletonFromBones = (bones: readonly SceneNode[]): Skeleton => {
  const boneInverses: Mat4[] = [];
  for (const bone of bones) {
    boneInverses.push(mat4Invert(bone.worldMatrix));
  }
  return { bones, boneInverses };
};

export const skinnedMeshNode = (
  options: SceneNodeOptions &
    Readonly<{ geometry: BufferGeometry; materialId: string; skeleton: Skeleton }>,
): MeshNode => ({
  ...makeBase("skinned-mesh", options),
  kind: "skinned-mesh",
  geometry: options.geometry,
  materialId: options.materialId,
  skeleton: options.skeleton,
});

export const updateWorldMatrices = (
  node: SceneNode,
  parentWorld: Mat4 = mat4Identity(),
): SceneNode => {
  const localMatrix = mat4Compose(node.position, node.quaternion, node.scale);
  const worldMatrix = mat4Multiply(parentWorld, localMatrix);
  const children: SceneNode[] = [];
  for (const child of node.children) {
    children.push(updateWorldMatrices(child, worldMatrix));
  }
  return { ...node, localMatrix, worldMatrix, children };
};

export const traverseScene = (node: SceneNode, visit: (entry: SceneNode) => void): SceneNode => {
  visit(node);
  for (const child of node.children) {
    traverseScene(child, visit);
  }
  return node;
};

export const boundingBoxOfNode = (node: MeshNode): Option.Option<Box3> => node.geometry.boundingBox;
