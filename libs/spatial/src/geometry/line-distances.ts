import { vec3Distance } from "@effect-three/math/math";
import { PAIR_SIZE, STEP, WHOLE } from "@effect-three/numbers";
import { Option, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry } from "#/types.ts";

import { bufferAttribute, readVec3 } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.line-distances.layout */
export type LineLayout = "connected" | "pairs";

const measureAlong = (pos: BufferAttribute, layout: LineLayout): Float32Array => {
  const along = new Float32Array(pos.count);
  let total = 0;
  for (let vert = 1; vert < pos.count; vert += STEP) {
    if (layout === "connected" || vert % PAIR_SIZE === WHOLE) {
      const from = readVec3(pos.array, vert - STEP, pos.itemSize);
      total += vec3Distance(from, readVec3(pos.array, vert, pos.itemSize));
    }
    along[vert] = total;
  }
  return along;
};

export const computeLineDistances = (
  geometry: BufferGeometry,
  layout: LineLayout = "connected",
): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos) || Option.isSome(geometry.index)) {
    return geometry;
  }
  const lineDistance = bufferAttribute(measureAlong(pos.value, layout), WHOLE);
  return { ...geometry, attributes: { ...geometry.attributes, lineDistance } };
};
