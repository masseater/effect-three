import { createMat4, mat3FromMat4, quatNormalize, vec3 } from "@effect-three/math/math";
import {
  BYTE_MAX,
  CUBIC_WEIGHT,
  NOTHING,
  SQUARED,
  STEP,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import { bufferAttribute, bufferGeometry, withBounds } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry, Quat, Vec3 } from "#/types.ts";

import { colorFromHarmonics, harmonicsBand, splatHarmonicsDegree } from "./harmonics.ts";

/** @hime5 effect-three.geometry.splats.harmonics-words */
export interface HarmonicsWords {
  readonly first?: Uint32Array;
  readonly second?: Uint32Array;
  readonly third?: Uint32Array;
}

/** @hime5 effect-three.geometry.splats.splat-cloud */
export interface SplatCloud {
  readonly centers: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array | Uint8ClampedArray;
  readonly harmonics?: HarmonicsWords;
}

/** @hime5 effect-three.geometry.splats.splat-tint */
export interface SplatTint {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

/** @hime5 effect-three.geometry.splats.covariance-cells */
const COVARIANCE_CELLS = Object.freeze([
  { row: 0, column: 0 },
  { row: 0, column: 1 },
  { row: 0, column: 2 },
  { row: 1, column: 1 },
  { row: 1, column: 2 },
  { row: 2, column: 2 },
]);

export const splatColorBytes = ({ alpha, blue, green, red }: SplatTint): readonly number[] =>
  EffArray.map((share: number) => share * BYTE_MAX)([
    ...EffArray.map(colorFromHarmonics)([red, green, blue]),
    alpha,
  ]);

export const splatCovariance = (scale: Vec3, rotation: Quat): readonly number[] => {
  const shape = createMat4().compose(vec3(), quatNormalize(rotation), scale);
  const cells = mat3FromMat4(shape.toImmutable());
  const cellAt = (row: number, column: number): number =>
    cells[column * VEC3_SIZE + row] ?? NOTHING;
  return EffArray.map(({ column, row }: Readonly<(typeof COVARIANCE_CELLS)[number]>) => {
    let total = 0;
    for (let axis = 0; axis < VEC3_SIZE; axis += STEP) {
      total += cellAt(row, axis) * cellAt(column, axis);
    }
    return total;
  })(COVARIANCE_CELLS);
};

const harmonicsAttributes = ({
  first,
  second,
  third,
}: HarmonicsWords): Readonly<Record<string, BufferAttribute>> => {
  const attributes: Record<string, BufferAttribute> = {};
  if (Predicate.isNotUndefined(first)) {
    attributes["sphericalHarmonics1"] = bufferAttribute(first, harmonicsBand(WHOLE).words);
  }
  if (Predicate.isNotUndefined(second)) {
    attributes["sphericalHarmonics2"] = bufferAttribute(second, harmonicsBand(SQUARED).words);
  }
  if (Predicate.isNotUndefined(third)) {
    attributes["sphericalHarmonics3"] = bufferAttribute(third, harmonicsBand(CUBIC_WEIGHT).words);
  }
  return attributes;
};

export const splatGeometry = (cloud: SplatCloud): Option.Option<BufferGeometry> => {
  const geometry = bufferGeometry({
    position: bufferAttribute(cloud.centers, VEC3_SIZE),
    covariance: bufferAttribute(cloud.covariances, COVARIANCE_CELLS.length),
    color: bufferAttribute(cloud.colors, VEC4_SIZE, { normalized: true }),
    ...harmonicsAttributes(cloud.harmonics ?? {}),
  });
  return splatHarmonicsDegree(geometry).pipe(Option.map(() => withBounds(geometry)));
};
