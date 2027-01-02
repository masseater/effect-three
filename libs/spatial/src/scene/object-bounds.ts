import { ONE, ZERO } from "@effect-three/core/numbers";
import { createBox3, createMat4, createVec3 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { Mat4Like, MutableBox3, MutableBufferGeometry, Object3DChildRef } from "#/types.ts";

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
  for (let index = ZERO; index < source.count; index += ONE) {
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

const vertexBox = ({ geometry, matrixWorld }: Object3DChildRef & ShapedNode): MutableBox3 => {
  const total = createBox3();
  const positions = geometry.getAttribute("position");
  if (Option.isSome(positions)) {
    for (let index = ZERO; index < positions.value.count; index += ONE) {
      const vertex = createVec3().fromBufferAttribute(positions.value, index);
      total.expandByPoint(vertex.applyMatrix4(matrixWorld));
    }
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
