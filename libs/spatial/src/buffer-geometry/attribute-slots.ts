import { vec3 } from "@effect-three/math/math";
import { Option } from "effect";

import { createBufferAttribute } from "#/buffers/index.ts";
import type { AttributeView, MutableBufferAttribute } from "#/buffers/index.ts";
import type { Vec3 } from "#/math-types.ts";

import type { GeometryView } from "./contract.ts";

/** @hime5 effect-three.buffer-geometry.triangle */
export type Triangle = readonly [number, number, number];

export const readXyz = (attribute: AttributeView, index: number): Vec3 =>
  vec3(attribute.getX(index), attribute.getY(index), attribute.getZ(index));

export const matchingAttribute = (
  geometry: GeometryView,
  name: string,
  shape: Readonly<{ count: number; itemSize: number }>,
): MutableBufferAttribute => {
  const known = geometry.getAttribute(name);
  if (Option.isSome(known) && known.value.count === shape.count) {
    return known.value;
  }
  const made = createBufferAttribute(
    new Float32Array(shape.count * shape.itemSize),
    shape.itemSize,
  );
  geometry.setAttribute(name, made);
  return made;
};
