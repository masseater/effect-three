import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { double, record } from "fast-check";
import {
  CinquefoilKnot,
  DecoratedTorusKnot4a,
  DecoratedTorusKnot4b,
  DecoratedTorusKnot5a,
  DecoratedTorusKnot5c,
  FigureEightPolynomialKnot,
  GrannyKnot,
  HeartCurve,
  HelixCurve,
  KnotCurve,
  TorusKnot,
  TrefoilKnot,
  TrefoilPolynomialKnot,
  VivianiCurve,
} from "three/addons/curves/CurveExtras.js";

import {
  cinquefoilKnot,
  decoratedTorusKnot4a,
  decoratedTorusKnot4b,
  decoratedTorusKnot5a,
  decoratedTorusKnot5c,
  figureEightPolynomialKnot,
  grannyKnot,
  heartCurve,
  helixCurve,
  knotCurve,
  torusKnot,
  trefoilKnot,
  trefoilPolynomialKnot,
  vivianiCurve,
} from "./index.ts";

/** @hime5 effect-three.test.knots-parity.plan */
const PLAN = { tolerance: 1e-9, runs: 200 } as const;

/** @hime5 effect-three.test.knots-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.knots-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.knots-parity.case */
const caseArb = record({
  param: double({ min: 0, max: 1, noNaN: true }),
  scale: double({ min: 0.5, max: 20, noNaN: true }),
});

/** @hime5 effect-three.test.knots-parity.knot-couple */
interface KnotPair {
  readonly own: Pick<ReturnType<typeof grannyKnot>, "getPoint">;
  readonly upstream: Readonly<{ getPoint: (param: number) => { toArray: () => number[] } }>;
}

/** @hime5 effect-three.test.knots-parity.own-scales */
const OWN = {
  heart: heartCurve,
  viviani: vivianiCurve,
  trefoil: trefoilKnot,
  torus: torusKnot,
  cinquefoil: cinquefoilKnot,
  trefoilPolynomial: trefoilPolynomialKnot,
  figureEight: figureEightPolynomialKnot,
  decorated4a: decoratedTorusKnot4a,
  decorated4b: decoratedTorusKnot4b,
  decorated5a: decoratedTorusKnot5a,
  decorated5c: decoratedTorusKnot5c,
};

/** @hime5 effect-three.test.knots-parity.upstream-scales */
const UPSTREAM = {
  heart: HeartCurve,
  viviani: VivianiCurve,
  trefoil: TrefoilKnot,
  torus: TorusKnot,
  cinquefoil: CinquefoilKnot,
  trefoilPolynomial: TrefoilPolynomialKnot,
  figureEight: FigureEightPolynomialKnot,
  decorated4a: DecoratedTorusKnot4a,
  decorated4b: DecoratedTorusKnot4b,
  decorated5a: DecoratedTorusKnot5a,
  decorated5c: DecoratedTorusKnot5c,
};

const knotPairs = (scale: number): Readonly<Record<string, KnotPair>> => ({
  granny: { own: grannyKnot(), upstream: new GrannyKnot() },
  loop: { own: knotCurve(), upstream: new KnotCurve() },
  helix: { own: helixCurve(), upstream: new HelixCurve() },
  ...pipe(
    OWN,
    EffRecord.map((create, name) => ({
      own: create(scale),
      upstream: new UPSTREAM[name](scale),
    })),
  ),
});

const plainPairs = (): Readonly<Record<string, KnotPair>> =>
  pipe(
    OWN,
    EffRecord.map((create, name) => ({ own: create(), upstream: new UPSTREAM[name]() })),
    EffRecord.mapKeys((name) => `plain ${name}`),
  );

const isClose = ({ own, upstream }: KnotPair, param: number): boolean => {
  const { x, y, zz } = own.getPoint(param);
  const mine = [x, y, zz];
  return pipe(
    upstream.getPoint(param).toArray(),
    EffArray.every(
      (value, index) => Math.abs((mine[index] ?? Number.NaN) - value) <= PLAN.tolerance,
    ),
  );
};

oracleProperty({
  id: "effect-three.curves.knots-match-three",
  owns: [
    "src/curves/knots/harmonics.ts#powerPoint",
    "src/curves/knots/harmonics.ts#ringPoint",
    "src/curves/knots/harmonics.ts#wavePoint",
    "src/curves/knots/knots.ts#grannyKnot",
  ],
  law: {
    statement: "Every named knot passes through the points of its three@0.188.0 counterpart.",
    authority: "three@0.188.0 examples/jsm/curves/CurveExtras.js",
    limits: "Scales from 0.5 to 20 and the default ones.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: ({ param, scale }, observe) => {
    for (const [name, pair] of EffRecord.toEntries({ ...knotPairs(scale), ...plainPairs() })) {
      observe(name, isClose(pair, param));
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three knot", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
