import { createBox3, createMat4, createVec3 } from "@effect-three/math/math";
import { NOTHING, STEP } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import type {
  Mat4Like,
  MutableBox3,
  MutableBufferGeometry,
  MutableVec3,
  Object3DChildRef,
} from "#/types.ts";

import type { MutableInstancedMesh } from "./mutable-instanced-mesh.ts";

/** @hime5 effect-three.scene.object-bounds.shaped */
interface ShapedNode {
  readonly geometry: Readonly<
    Pick<MutableBufferGeometry, "boundingBox" | "computeBoundingBox" | "getAttribute">
  >;
}

type InstanceSource = Readonly<Pick<MutableInstancedMesh, "count" | "getMatrixAt">>;

const isShaped = (node: Object3DChildRef): node is Object3DChildRef & ShapedNode =>
  Predicate.hasProperty(node, "geometry") && Predicate.hasProperty(node.geometry, "getAttribute");

const isInstanced = (node: Object3DChildRef): node is InstanceSource & Object3DChildRef =>
  node.isInstancedMesh && Predicate.hasProperty(node, "getMatrixAt");

const include = (
  total: Readonly<Pick<MutableBox3, "expandByPoint">>,
  part: Readonly<Pick<MutableBox3, "isEmpty" | "max" | "min">>,
): void => {
  if (!part.isEmpty()) {
    total.expandByPoint(part.min);
    total.expandByPoint(part.max);
  }
};

const placedBox = (box: Readonly<Pick<MutableBox3, "clone">>, place: Mat4Like): MutableBox3 =>
  box.clone().applyMatrix4(place);

const instancesBox = (
  source: InstanceSource,
  box: Readonly<Pick<MutableBox3, "clone">>,
): MutableBox3 => {
  const total = createBox3();
  const place = createMat4();
  for (let index = 0; index < source.count; index += STEP) {
    source.getMatrixAt(index, place);
    include(total, placedBox(box, place));
  }
  return total;
};

const looseBox = (node: Object3DChildRef & ShapedNode): MutableBox3 => {
  const box = Option.getOrElse(node.geometry.boundingBox, () => node.geometry.computeBoundingBox());
  if (isInstanced(node)) {
    return instancesBox(node, box);
  }
  return box;
};

export const worldVerticesOf = (node: Object3DChildRef): readonly MutableVec3[] => {
  if (!isShaped(node)) {
    return [];
  }
  return Option.match(node.geometry.getAttribute("position"), {
    onNone: () => [],
    onSome: (positions) =>
      EffArray.makeBy(positions.count, (index) =>
        createVec3().fromBufferAttribute(positions, index).applyMatrix4(node.matrixWorld),
      ).slice(NOTHING, positions.count),
  });
};

const vertexBox = (node: Object3DChildRef): MutableBox3 => {
  const total = createBox3();
  for (const vertex of worldVerticesOf(node)) {
    total.expandByPoint(vertex);
  }
  return total;
};

const nodeBox = (node: Object3DChildRef & ShapedNode, isPrecise: boolean): MutableBox3 => {
  if (isPrecise && !node.isInstancedMesh && !node.isMultiDrawMesh) {
    return vertexBox(node);
  }
  return placedBox(looseBox(node), node.matrixWorld);
};

export const boundingBoxOfObject = (
  root: Readonly<Pick<Object3DChildRef, "traverse">>,
  isPrecise = false,
): MutableBox3 => {
  const total = createBox3();
  root.traverse((node) => {
    node.updateWorldMatrix(false, false);
    if (isShaped(node)) {
      include(total, nodeBox(node, isPrecise));
    }
  });
  return total;
};
