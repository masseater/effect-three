import {
  NOTHING,
  PAIR_SIZE,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import { wireframeGeometry } from "#/geometry/edges.ts";
import {
  bufferAttribute,
  bufferGeometry,
  computeBoundingBox,
  computeBoundingSphere,
} from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.geometry.wide-lines.options */
export interface WideLineOptions {
  readonly positions: ArrayLike<number>;
  readonly colors?: ArrayLike<number>;
}

/** @hime5 effect-three.geometry.wide-lines.rows */
const RIBBON_ROWS = {
  cap: { height: 2, along: 2 },
  end: { height: 1, along: 1 },
  start: { height: 0, along: -1 },
  tail: { height: -1, along: -2 },
} as const;

/** @hime5 spatial.geometry.wide-lines.segments.ribbon */
const RIBBON = Object.freeze([
  RIBBON_ROWS.cap,
  RIBBON_ROWS.end,
  RIBBON_ROWS.start,
  RIBBON_ROWS.tail,
]);

/** @hime5 effect-three.geometry.wide-lines.ribbon-faces */
const RIBBON_FACES = "0 2 1 2 3 1 2 4 3 4 5 3 4 6 5 6 7 5";

const ribbonAttributes = (): Readonly<Record<string, BufferAttribute>> => ({
  position: bufferAttribute(
    Float32Array.from(
      EffArray.flatMap(({ height }: (typeof RIBBON)[number]) => [
        [-WHOLE, height, NOTHING],
        [WHOLE, height, NOTHING],
      ])(RIBBON).flat(),
    ),
    VEC3_SIZE,
  ),
  uv: bufferAttribute(
    Float32Array.from(
      EffArray.flatMap(({ along }: (typeof RIBBON)[number]) => [
        [-WHOLE, along],
        [WHOLE, along],
      ])(RIBBON).flat(),
    ),
    VEC2_SIZE,
  ),
});

const ribbonFaces = (): BufferAttribute => {
  const corners = EffString.split(" ")(RIBBON_FACES);
  return bufferAttribute(Uint16Array.from(EffArray.map(Number)(corners)), WHOLE);
};

const everySecond = (values: ArrayLike<number>, offset: number): BufferAttribute => {
  const stride = VEC3_SIZE * PAIR_SIZE;
  const count = Math.floor(values.length / stride);
  const array = new Float32Array(count * VEC3_SIZE);
  for (let index = 0; index < array.length; index += STEP) {
    const segment = Math.floor(index / VEC3_SIZE);
    const source = segment * stride + offset + (index % VEC3_SIZE);
    array[index] = values[source] ?? NOTHING;
  }
  return bufferAttribute(array, VEC3_SIZE, { stepMode: "instance" });
};

const colorAttributes = (colors?: ArrayLike<number>): Readonly<Record<string, BufferAttribute>> => {
  if (Predicate.isUndefined(colors)) {
    return {};
  }
  return {
    instanceColorStart: everySecond(colors, NOTHING),
    instanceColorEnd: everySecond(colors, VEC3_SIZE),
  };
};

const withEndBounds = (geometry: BufferGeometry, positions: ArrayLike<number>): BufferGeometry => {
  const ends = bufferGeometry({
    position: bufferAttribute(Float32Array.from(positions), VEC3_SIZE),
  });
  const box = computeBoundingBox(ends);
  return {
    ...geometry,
    boundingBox: Option.some(box),
    boundingSphere: Option.some(computeBoundingSphere({ ...ends, boundingBox: Option.some(box) })),
  };
};

export const lineSegmentsGeometry = ({ colors, positions }: WideLineOptions): BufferGeometry => {
  const instanceStart = everySecond(positions, NOTHING);
  const ribbon = bufferGeometry(
    {
      ...ribbonAttributes(),
      instanceStart,
      instanceEnd: everySecond(positions, VEC3_SIZE),
      ...colorAttributes(colors),
    },
    {
      index: Option.some(ribbonFaces()),
      instanceCount: instanceStart.count,
    },
  );
  return withEndBounds(ribbon, positions);
};

const joinNeighbours = (points: ArrayLike<number>): Float32Array => {
  const reach = Math.max(points.length - VEC3_SIZE, NOTHING);
  const joined = new Float32Array(reach * TWICE);
  for (let start = 0; start < reach; start += VEC3_SIZE) {
    for (let component = 0; component < VEC3_SIZE * PAIR_SIZE; component += STEP) {
      joined[start * TWICE + component] = points[start + component] ?? NOTHING;
    }
  }
  return joined;
};

export const lineGeometry = ({ colors, positions }: WideLineOptions): BufferGeometry => {
  const joined = { positions: joinNeighbours(positions) };
  if (Predicate.isUndefined(colors)) {
    return lineSegmentsGeometry(joined);
  }
  return lineSegmentsGeometry({ ...joined, colors: joinNeighbours(colors) });
};

export const wireframeLineGeometry = (geometry: BufferGeometry): BufferGeometry => {
  const { attributes } = wireframeGeometry(geometry);
  const { position: { array } = { array: [] } } = attributes;
  return lineSegmentsGeometry({ positions: array });
};
