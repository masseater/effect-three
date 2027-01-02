import { vec3, vec3Add, vec3Cross, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { STEP, VEC3_SIZE, Z_OFFSET } from "@effect-three/numbers";
import { Option } from "effect";

import type { AttributeView } from "#/buffers/index.ts";

import { matchingAttribute, readXyz } from "./attribute-slots.ts";
import type { Triangle } from "./attribute-slots.ts";
import type { GeometryView } from "./contract.ts";

const cornerReader = (index: Option.Option<AttributeView>): ((at: number) => number) =>
  Option.match(index, {
    onNone: () => (at: number) => at,
    onSome: (known) => (at: number) => known.getX(at),
  });

export const normalizeNormals = (geometry: GeometryView): GeometryView => {
  const normals = geometry.getAttribute("normal");
  if (Option.isSome(normals)) {
    const attribute = normals.value;
    for (let index = 0; index < attribute.count; index += STEP) {
      attribute.setXYZ(index, vec3Normalize(readXyz(attribute, index)));
    }
  }
  return geometry;
};

const addFaceNormals = (
  position: AttributeView,
  normal: AttributeView,
  index: Option.Option<AttributeView>,
): AttributeView => {
  const cornerAt = cornerReader(index);
  const { count } = Option.getOrElse(index, () => position);
  for (let at = 0; at + Z_OFFSET < count; at += VEC3_SIZE) {
    const corners: Triangle = [cornerAt(at), cornerAt(at + STEP), cornerAt(at + Z_OFFSET)];
    const [first, second, third] = corners;
    const middle = readXyz(position, second);
    const face = vec3Cross(
      vec3Sub(readXyz(position, third), middle),
      vec3Sub(readXyz(position, first), middle),
    );
    for (const corner of corners) {
      normal.setXYZ(corner, vec3Add(readXyz(normal, corner), face));
    }
  }
  return normal;
};

const fillNormals = (geometry: GeometryView, position: AttributeView): GeometryView => {
  const normal = matchingAttribute(geometry, "normal", {
    count: position.count,
    itemSize: VEC3_SIZE,
  });
  for (let index = 0; index < normal.count; index += STEP) {
    normal.setXYZ(index, vec3());
  }
  addFaceNormals(position, normal, geometry.index);
  normalizeNormals(geometry);
  normal.needsUpdate = true;
  return geometry;
};

export const addVertexNormals = (geometry: GeometryView): GeometryView => {
  const known = geometry.getAttribute("position");
  if (Option.isSome(known)) {
    fillNormals(geometry, known.value);
  }
  return geometry;
};
