import { createMat4 } from "@effect-three/math/math";
import { NOTHING, STEP, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import {
  arrayFormatOf,
  createBufferAttribute,
  createFloat32BufferAttribute,
  createUint16BufferAttribute,
  createUint32BufferAttribute,
  makeArray,
  wrapBufferAttribute,
} from "#/buffers/index.ts";
import type {
  AttributeView,
  BufferAttributeInput,
  MutableBufferAttribute,
  NumericTypedArray,
} from "#/buffers/index.ts";
import type { Mat4, Mat4Like } from "#/math-types.ts";

import type { IndexInput, PointInput } from "./contract.ts";

/** @hime5 effect-three.buffer-geometry.wide-index-start */
const WIDE_INDEX_START = 65_535;

const isMutableAttribute = (value: BufferAttributeInput): value is MutableBufferAttribute =>
  "addUpdateRange" in value && "version" in value;

export const ensureMutableAttribute = (input: BufferAttributeInput): MutableBufferAttribute => {
  if (isMutableAttribute(input)) {
    return input;
  }
  return wrapBufferAttribute(input);
};

const attributeFromCorners = (corners: readonly number[]): MutableBufferAttribute => {
  if (
    pipe(
      corners,
      EffArray.some((corner) => corner >= WIDE_INDEX_START),
    )
  ) {
    return createUint32BufferAttribute(corners, WHOLE);
  }
  return createUint16BufferAttribute(corners, WHOLE);
};

export const attributeFromIndex = (
  index: IndexInput | Option.Option<BufferAttributeInput>,
): Option.Option<MutableBufferAttribute> => {
  if (Option.isOption(index)) {
    return index.pipe(Option.map((attribute) => ensureMutableAttribute(attribute)));
  }
  if ("array" in index) {
    return Option.some(ensureMutableAttribute(index));
  }
  return Option.some(attributeFromCorners(index));
};

export const attributeFromPoints = (
  points: readonly PointInput[],
  known: Option.Option<MutableBufferAttribute>,
): MutableBufferAttribute => {
  const position = Option.getOrElse(known, () =>
    createFloat32BufferAttribute(points.length * VEC3_SIZE, VEC3_SIZE),
  );
  for (const [index, { x, y, zz = NOTHING }] of points.entries()) {
    if (index < position.count) {
      position.setXYZ(index, [x, y, zz]);
    }
  }
  position.needsUpdate = true;
  return position;
};

export const expandAttribute = (
  attribute: AttributeView,
  corners: NumericTypedArray,
): MutableBufferAttribute => {
  const { array, itemSize, normalized } = attribute.toDescriptor();
  const expanded = makeArray(arrayFormatOf(array), new Uint8Array(corners.length * itemSize));
  for (let at = 0; at < corners.length; at += STEP) {
    const from = (corners[at] ?? NOTHING) * itemSize;
    expanded.set(array.subarray(from, from + itemSize), at * itemSize);
  }
  return createBufferAttribute(expanded, itemSize, { normalized });
};

export const toMatrix = (mat: Mat4Like): Mat4 => {
  if ("elements" in mat) {
    return createMat4().copy(mat).toImmutable();
  }
  return mat;
};
