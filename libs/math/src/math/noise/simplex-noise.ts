import {
  BYTE_MOD,
  LAST_OFFSET,
  NOTHING,
  PAIR_SIZE,
  SQUARED,
  STEP,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import { euclideanModulo } from "#/math/utils.ts";

/** @hime5 effect-three.math.simplex-noise.dimension */
interface SimplexShape {
  readonly reach: number;
  readonly gain: number;
  readonly gradients: number;
  readonly signs: number;
  readonly isTieAhead: boolean;
  readonly isSignReversed: boolean;
}

/** @hime5 effect-three.math.simplex-noise.plane-shape */
const PLANE_SHAPE: SimplexShape = {
  reach: 0.5,
  gain: 70,
  gradients: 12,
  signs: 4,
  isTieAhead: false,
  isSignReversed: false,
};

/** @hime5 effect-three.math.simplex-noise.space-shape */
const SPACE_SHAPE: SimplexShape = {
  reach: 0.6,
  gain: 32,
  gradients: 12,
  signs: 4,
  isTieAhead: true,
  isSignReversed: false,
};

/** @hime5 effect-three.math.simplex-noise.time-shape */
const TIME_SHAPE: SimplexShape = {
  reach: 0.6,
  gain: 27,
  gradients: 32,
  signs: 8,
  isTieAhead: false,
  isSignReversed: true,
};

/** @hime5 effect-three.math.simplex-noise.noise */
export interface SimplexNoise {
  readonly noise: (x: number, y: number) => number;
  readonly noise3d: (x: number, y: number, zz: number) => number;
  readonly noise4d: (...position: readonly [number, number, number, number]) => number;
}

const sum = (values: readonly number[]): number => {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
};

const ranksOf = (offsets: readonly number[], isTieAhead: boolean): readonly number[] =>
  EffArray.map((mine: number, slot) => {
    let rank = 0;
    for (const [other, value] of offsets.entries()) {
      const isTieWon = value === mine && isTieAhead === slot < other;
      if (other !== slot && (mine > value || isTieWon)) {
        rank += STEP;
      }
    }
    return rank;
  })(offsets);

const skippedAxis = (code: number, axes: number, shape: SimplexShape): number => {
  const group = Math.floor(code / shape.signs);
  if (shape.isSignReversed) {
    return group;
  }
  return axes - STEP - group;
};

const gradientDot = (code: number, offsets: readonly number[], shape: SimplexShape): number => {
  const skipped = skippedAxis(code, Math.max(offsets.length, VEC3_SIZE), shape);
  const kept = pipe(
    offsets,
    EffArray.map((value, axis) => ({ value, axis })),
    EffArray.filter(({ axis }) => axis !== skipped),
  );
  let total = 0;
  for (const { axis, value } of kept) {
    let place = axis - Number(axis > skipped);
    if (shape.isSignReversed) {
      place = VEC4_SIZE - VEC2_SIZE - place;
    }
    const isFlipped = Math.floor(code / SQUARED ** place) % PAIR_SIZE === WHOLE;
    total += value * (WHOLE - PAIR_SIZE * Number(isFlipped));
  }
  return total;
};

const cornerShare = (offsets: readonly number[], shape: SimplexShape, code: number): number => {
  const near = shape.reach - sum(EffArray.map((value: number) => value * value)(offsets));
  if (near < NOTHING) {
    return NOTHING;
  }
  return near ** VEC4_SIZE * gradientDot(code, offsets, shape);
};

/** @hime5 effect-three.math.simplex-noise.lattice */
interface SimplexLattice {
  readonly cell: readonly number[];
  readonly offsets: readonly number[];
  readonly unskew: number;
}

const latticeAt = (position: readonly number[]): SimplexLattice => {
  const axes = position.length;
  const root = Math.sqrt(axes + STEP);
  const skew = (sum(position) * (root - WHOLE)) / axes;
  const unskew = (axes + STEP - root) / ((axes + STEP) * axes);
  const cell = EffArray.map((value: number) => Math.floor(value + skew))(position);
  const origin = sum(cell) * unskew;
  const offsets = EffArray.map((value: number, axis) => value - ((cell[axis] ?? NOTHING) - origin))(
    position,
  );
  return { cell, offsets, unskew };
};

const hashCell = (
  cell: readonly number[],
  steps: readonly number[],
  permute: (index: number) => number,
): number => {
  let hash = 0;
  for (let axis = cell.length - LAST_OFFSET; axis >= NOTHING; axis -= STEP) {
    const place = euclideanModulo(cell[axis] ?? NOTHING, BYTE_MOD);
    hash = permute(place + (steps[axis] ?? NOTHING) + hash);
  }
  return hash;
};

const sampleSimplex = (
  position: readonly number[],
  shape: SimplexShape,
  permute: (index: number) => number,
): number => {
  const axes = position.length;
  const { cell, offsets, unskew } = latticeAt(position);
  const ranks = ranksOf(offsets, shape.isTieAhead);
  let total = 0;
  for (let corner = 0; corner <= axes; corner += STEP) {
    const steps = EffArray.map((rank: number) => Number(rank >= axes - corner))(ranks);
    const away = EffArray.map(
      (value: number, axis) => value - (steps[axis] ?? NOTHING) + corner * unskew,
    )(offsets);
    total += cornerShare(away, shape, hashCell(cell, steps, permute) % shape.gradients);
  }
  return shape.gain * total;
};

export const createSimplexNoise = (random: () => number): SimplexNoise => {
  const permutation = Uint8Array.from(
    EffArray.makeBy(BYTE_MOD, () => Math.floor(random() * BYTE_MOD)),
  );
  const permute = (index: number): number => permutation[index % BYTE_MOD] ?? NOTHING;
  return {
    noise: (...position) => sampleSimplex(position, PLANE_SHAPE, permute),
    noise3d: (...position) => sampleSimplex(position, SPACE_SHAPE, permute),
    noise4d: (...position) => sampleSimplex(position, TIME_SHAPE, permute),
  };
};
