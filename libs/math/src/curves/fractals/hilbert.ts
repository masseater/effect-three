import { MIDPOINT, NOTHING, STEP } from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import { vec3, vec3Add, vec3Scale } from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.hilbert.options */
export interface HilbertOptions {
  readonly center?: Vec3;
  readonly size?: number;
  readonly iterations?: number;
}

/** @hime5 effect-three.curves.hilbert.cell */
interface HilbertCell {
  readonly corners: readonly Vec3[];
  readonly turns: readonly string[];
}

/** @hime5 effect-three.curves.hilbert.defaults */
const HILBERT_DEFAULTS = { size: 10, iterations: 1 };

/** @hime5 effect-three.curves.hilbert.square */
const SQUARE: HilbertCell = {
  corners: [
    { x: -1, y: 0, zz: -1 },
    { x: -1, y: 0, zz: 1 },
    { x: 1, y: 0, zz: 1 },
    { x: 1, y: 0, zz: -1 },
  ],
  turns: ["0321", "0123", "0123", "2103"],
};

/** @hime5 effect-three.curves.hilbert.cube */
const CUBE: HilbertCell = {
  corners: [
    { x: -1, y: 1, zz: -1 },
    { x: -1, y: 1, zz: 1 },
    { x: -1, y: -1, zz: 1 },
    { x: -1, y: -1, zz: -1 },
    { x: 1, y: -1, zz: -1 },
    { x: 1, y: -1, zz: 1 },
    { x: 1, y: 1, zz: 1 },
    { x: 1, y: 1, zz: -1 },
  ],
  turns: [
    "03476521",
    "07612543",
    "07612543",
    "23016745",
    "23016745",
    "43256107",
    "43256107",
    "65210347",
  ],
};

const walk = (
  cell: HilbertCell,
  at: Readonly<Required<HilbertOptions>>,
  order: readonly Vec3[],
): readonly Vec3[] => {
  const half = at.size * MIDPOINT;
  const points = EffArray.map((corner: Vec3) => vec3Add(at.center, vec3Scale(corner, half)))(order);
  if (at.iterations <= NOTHING) {
    return points;
  }
  return pipe(
    EffArray.zip(points, cell.turns),
    EffArray.flatMap(([center, turn]) => {
      const turned = EffArray.map((digit: string) => order[Number(digit)] ?? vec3())(
        EffArray.fromIterable(turn),
      );
      return walk(cell, { center, size: half, iterations: at.iterations - STEP }, turned);
    }),
  );
};

const startWalk = (cell: HilbertCell, options: HilbertOptions): readonly Vec3[] =>
  walk(cell, { ...HILBERT_DEFAULTS, center: vec3(), ...options }, cell.corners);

export const hilbert2D = (options: HilbertOptions = {}): readonly Vec3[] =>
  startWalk(SQUARE, options);

export const hilbert3D = (options: HilbertOptions = {}): readonly Vec3[] =>
  startWalk(CUBE, options);
