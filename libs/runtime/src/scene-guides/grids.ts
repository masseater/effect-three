import { vec3 } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, PAIR_SIZE, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { HelperLines } from "./helper-lines.ts";
import { helperGeometry, paintGeometry, plainLine, tintOf } from "./parts.ts";
import type { HelperColor, LineHandle, Point } from "./parts.ts";

/** @hime5 effect-three.helpers.grids.options */
interface GridOptions {
  readonly size?: number;
  readonly divisions?: number;
  readonly color1?: HelperColor;
  readonly color2?: HelperColor;
}

/** @hime5 effect-three.helpers.grids.polar-options */
interface PolarGridOptions extends Omit<GridOptions, "size"> {
  readonly radius?: number;
  readonly sectors?: number;
  readonly rings?: number;
}

/** @hime5 effect-three.helpers.grids.square */
const SQUARE = { size: 10, divisions: 10, color1: "#444444", color2: "#888888" } as const;

/** @hime5 effect-three.helpers.grids.polar */
const POLAR = { ...SQUARE, radius: 10, sectors: 16, rings: 8, divisions: 64 } as const;

type GridColor = ReturnType<typeof tintOf>;

/** @hime5 effect-three.helpers.grids.stroke */
interface Stroke {
  readonly from: Point;
  readonly to: Point;
  readonly tint: GridColor;
}

const paintedLines = (strokes: readonly Stroke[]): LineHandle => {
  const geometry = helperGeometry(EffArray.flatMap(({ from, to }: Stroke) => [from, to])(strokes));
  paintGeometry(geometry, EffArray.flatMap(({ tint }: Stroke) => [tint, tint])(strokes));
  return new HelperLines("line-segments", geometry, plainLine({ vertexColors: true }));
};

const pickTint = (
  isFirst: boolean,
  { color1, color2 }: Readonly<{ color1: HelperColor; color2: HelperColor }>,
): GridColor => {
  if (isFirst) {
    return tintOf(color1);
  }
  return tintOf(color2);
};

export const createGridHelper = (options: GridOptions = {}): LineHandle => {
  const asked = { ...SQUARE, ...options };
  const { size, divisions } = asked;
  const half = size * MIDPOINT;
  const strokes: Stroke[] = [];
  let along = -half;
  for (let index = 0; index <= divisions; index += STEP) {
    const tint = pickTint(index === divisions * MIDPOINT, asked);
    strokes.push(
      { from: vec3(-half, NOTHING, along), to: vec3(half, NOTHING, along), tint },
      { from: vec3(along, NOTHING, -half), to: vec3(along, NOTHING, half), tint },
    );
    along += size / divisions;
  }
  return paintedLines(strokes);
};

const onCircle = (share: number, radius: number): Point => {
  const angle = share * Math.PI * TWICE;
  return vec3(Math.sin(angle) * radius, NOTHING, Math.cos(angle) * radius);
};

type PolarGrid = Readonly<Required<PolarGridOptions>>;

const sectorStrokes = (polar: PolarGrid): readonly Stroke[] => {
  const { sectors, radius } = polar;
  if (sectors <= WHOLE) {
    return [];
  }
  return Array.from({ length: sectors }, (_sector, index) => ({
    from: vec3(),
    to: onCircle(index / sectors, radius),
    tint: pickTint(index % PAIR_SIZE === WHOLE, polar),
  }));
};

const ringStrokes = (polar: PolarGrid, ring: number): readonly Stroke[] => {
  const { divisions, radius, rings } = polar;
  const reach = radius - (radius / rings) * ring;
  const tint = pickTint(ring % PAIR_SIZE === WHOLE, polar);
  return Array.from({ length: divisions }, (_step, step) => ({
    from: onCircle(step / divisions, reach),
    to: onCircle((step + STEP) / divisions, reach),
    tint,
  }));
};

export const createPolarGridHelper = (options: PolarGridOptions = {}): LineHandle => {
  const polar = { ...POLAR, ...options };
  const rings = Array.from({ length: polar.rings }, (_ring, ring) => ringStrokes(polar, ring));
  return paintedLines([...sectorStrokes(polar), ...EffArray.flatten(rings)]);
};
