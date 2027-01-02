import { FLIPPED, NOTHING, TRIANGLE_CORNERS, TWICE, WHOLE } from "@effect-three/numbers";

import type { BufferGeometry } from "#/types.ts";

import { bufferAttribute, bufferGeometry } from "./mesh-helpers.ts";

const quadUvs = (flipsY: boolean): readonly number[] => {
  if (flipsY) {
    return [NOTHING, TWICE, NOTHING, NOTHING, TWICE, NOTHING];
  }
  return [NOTHING, FLIPPED, NOTHING, WHOLE, TWICE, WHOLE];
};

const quadCorners = (): Float32Array =>
  new Float32Array([
    FLIPPED,
    TRIANGLE_CORNERS,
    NOTHING,
    FLIPPED,
    FLIPPED,
    NOTHING,
    TRIANGLE_CORNERS,
    FLIPPED,
    NOTHING,
  ]);

export const quadGeometry = (flipsY = false): BufferGeometry => {
  const uvs = new Float32Array(quadUvs(flipsY));
  return bufferGeometry({
    position: bufferAttribute(quadCorners(), TRIANGLE_CORNERS),
    uv: bufferAttribute(uvs, TWICE),
  });
};
