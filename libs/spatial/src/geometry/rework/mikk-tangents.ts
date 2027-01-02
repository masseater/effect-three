import { normalizeComponent } from "@effect-three/math/math";
import { STEP, VEC4_SIZE, W_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { arrayFormatOf, makeArray, wrapBufferAttribute } from "#/buffers/index.ts";
import { toNonIndexed } from "#/geometry/attributes.ts";
import { bufferAttribute } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.geometry.mikk-tangents.generator */
type TangentGenerator = (
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
) => Float32Array;

/** @hime5 effect-three.geometry.mikk-tangents.small-formats */
const SMALL_FORMATS: ReadonlySet<string> = new Set(["Int8Array", "Int16Array"]);

const floatsOf = (attribute: BufferAttribute): Float32Array => {
  const view = wrapBufferAttribute(attribute);
  const floats: number[] = [];
  for (let vertex = 0; vertex < view.count; vertex += STEP) {
    for (let component = 0; component < view.itemSize; component += STEP) {
      floats.push(view.getComponent(vertex, component));
    }
  }
  return new Float32Array(floats);
};

const storeLike = (normal: BufferAttribute, tangents: readonly number[]): BufferAttribute => {
  const format = arrayFormatOf(normal.array);
  if (!normal.normalized || !SMALL_FORMATS.has(format)) {
    return bufferAttribute(new Float32Array(tangents), VEC4_SIZE);
  }
  const packed = EffArray.map((value: number) => normalizeComponent(value, format))(tangents);
  return bufferAttribute(makeArray(format, packed), VEC4_SIZE, { normalized: true });
};

const withTangent = (geometry: BufferGeometry, tangent: BufferAttribute): BufferGeometry => ({
  ...geometry,
  attributes: { ...geometry.attributes, tangent },
});

export const computeMikkTangents = (
  geometry: BufferGeometry,
  generateTangents: TangentGenerator,
  isSignFlipped = true,
): Option.Option<BufferGeometry> => {
  const flat = toNonIndexed(geometry);
  return Option.all({
    position: EffRecord.get(flat.attributes, "position"),
    normal: EffRecord.get(flat.attributes, "normal"),
    uv: EffRecord.get(flat.attributes, "uv"),
  }).pipe(
    Option.map(({ normal, position, uv }) => {
      const tangents = generateTangents(floatsOf(position), floatsOf(normal), floatsOf(uv));
      const signed = EffArray.map((value: number, place) => {
        if (isSignFlipped && place % VEC4_SIZE === W_OFFSET) {
          return -value;
        }
        return value;
      })([...tangents]);
      const tangent = storeLike(normal, signed);
      return tangent;
    }),
    Option.map((tangent) => withTangent(flat, tangent)),
  );
};
