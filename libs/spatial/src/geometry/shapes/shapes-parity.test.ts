import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { boolean, double, integer, record } from "fast-check";
import type { BufferGeometry as UpstreamGeometry } from "three";
import { BoxLineGeometry } from "three/addons/geometries/BoxLineGeometry.js";
import { klein, mobius, mobius3d, plane } from "three/addons/geometries/ParametricFunctions.js";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { TeapotGeometry } from "three/addons/geometries/TeapotGeometry.js";

import {
  boxLineGeometry,
  kleinSurface,
  mobius3dSurface,
  mobiusSurface,
  parametricGeometry,
  planeSurface,
  roundedBoxGeometry,
  teapotGeometry,
} from "./index.ts";

/** @hime5 effect-three.test.shapes-parity.plan */
const PLAN = {
  tolerance: 3e-5,
  runs: 60,
  unit: 1,
} as const;

/** @hime5 effect-three.test.shapes-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.shapes-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

type OwnGeometry = ReturnType<typeof teapotGeometry>;

/** @hime5 effect-three.test.shapes-parity.size */
const sizeArb = double({ min: 0.4, max: 3, noNaN: true });

/** @hime5 effect-three.test.shapes-parity.count */
const countArb = integer({ min: 1, max: 6 });

/** @hime5 effect-three.test.shapes-parity.case */
const caseArb = record({
  size: record({ x: sizeArb, y: sizeArb, zz: sizeArb }),
  steps: record({ across: countArb, down: countArb, deep: countArb }),
  radius: double({ min: 0.01, max: 1, noNaN: true }),
  isFirst: boolean(),
  isSecond: boolean(),
  isThird: boolean(),
});

/** @hime5 effect-three.test.shapes-parity.plan-shape */
interface ShapeCase {
  readonly size: Readonly<{ x: number; y: number; zz: number }>;
  readonly steps: Readonly<{ across: number; down: number; deep: number }>;
  readonly radius: number;
  readonly isFirst: boolean;
  readonly isSecond: boolean;
  readonly isThird: boolean;
}

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

const numbersOf = (
  attribute: Option.Option<Readonly<{ array: ArrayLike<number> }>>,
): readonly number[] =>
  attribute.pipe(
    Option.map(({ array: numbers }) =>
      EffArray.makeBy(numbers.length, (at) => numbers[at] ?? Number.NaN),
    ),
    Option.getOrElse((): readonly number[] => []),
  );

const matches = (own: OwnGeometry, upstream: UpstreamGeometry): boolean =>
  isClose(numbersOf(own.index), numbersOf(Option.fromNullOr(upstream.index))) &&
  pipe(
    EffArray.union(EffRecord.keys(own.attributes), EffRecord.keys(upstream.attributes)),
    EffArray.every((name) =>
      isClose(
        numbersOf(EffRecord.get(own.attributes, name)),
        numbersOf(EffRecord.get(upstream.attributes, name)),
      ),
    ),
  );

const compareSurfaces = ({ steps }: ShapeCase): Readonly<Record<string, boolean>> => {
  const own = (surface: typeof kleinSurface): OwnGeometry =>
    parametricGeometry(surface, steps.across, steps.down);
  const upstream = (surface: typeof klein): UpstreamGeometry =>
    new ParametricGeometry(surface, steps.across, steps.down);
  return {
    klein: matches(own(kleinSurface), upstream(klein)),
    mobius: matches(own(mobiusSurface), upstream(mobius)),
    mobius3d: matches(own(mobius3dSurface), upstream(mobius3d)),
    plane: matches(own(planeSurface), upstream(plane)),
  };
};

const compareBoxes = ({ radius, size, steps }: ShapeCase): Readonly<Record<string, boolean>> => {
  const { x: width, y: height, zz: depth } = size;
  return {
    lines: matches(
      boxLineGeometry({
        width,
        height,
        depth,
        widthSegments: steps.across,
        heightSegments: steps.down,
        depthSegments: steps.deep,
      }),
      new BoxLineGeometry(width, height, depth, steps.across, steps.down, steps.deep),
    ),
    rounded: matches(
      roundedBoxGeometry({ width, height, depth, segments: steps.across, radius }),
      new RoundedBoxGeometry(width, height, depth, steps.across, radius),
    ),
  };
};

const compareTeapot = ({ isFirst, isSecond, isThird, radius, steps }: ShapeCase): boolean => {
  const segments = steps.across + PLAN.unit;
  return matches(
    teapotGeometry({
      size: radius,
      segments,
      hasBottom: isFirst,
      hasLid: isSecond,
      isLidFitted: isThird,
      isBlinn: isFirst === isThird,
    }),
    new TeapotGeometry(radius, segments, isFirst, isSecond, true, isThird, isFirst === isThird),
  );
};

const compare = (plan: ShapeCase): Readonly<Record<string, boolean>> => ({
  teapot: compareTeapot(plan),
  ...compareBoxes(plan),
  ...compareSurfaces(plan),
});

oracleProperty({
  id: "effect-three.geometry.shapes-match-three",
  owns: [
    "src/geometry/shapes/box-lines.ts#boxLineGeometry",
    "src/geometry/shapes/parametric.ts#parametricGeometry",
    "src/geometry/shapes/rounded-box.ts#roundedBoxGeometry",
    "src/geometry/shapes/surfaces.ts#kleinSurface",
    "src/geometry/shapes/teapot.ts#teapotGeometry",
  ],
  law: {
    statement:
      "The extra geometry builders give the indices, positions, normals and texture coordinates of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/geometries",
    limits: "Up to 7 segments a side; the decal is cut from a scaled sphere.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries(compare(plan))) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three geometry", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
