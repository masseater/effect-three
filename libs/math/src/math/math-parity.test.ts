import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, pipe } from "effect";
import { constantFrom, integer, record } from "fast-check";
import { Box2, MathUtils, Quaternion, Vector2 } from "three";

import type { Vec2 } from "#/types.ts";

import {
  createBox2,
  createSeededRandom,
  createUuid,
  denormalizeComponent,
  isPowerOfTwo,
  normalizeComponent,
  quatFromProperEuler,
} from "./index.ts";

/** @hime5 effect-three.test.math-parity.plan */
const MATH_PLAN = {
  tolerance: 1e-9,
  runs: 200,
  quarter: 4,
  orders: ["XYX", "YZY", "ZXZ", "XZX", "YXY", "ZYZ"],
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
} as const;

/** @hime5 effect-three.test.math-parity.extent */
const EXTENT = { x: 1, y: 2 } as const;

/** @hime5 effect-three.test.math-parity.seeds */
const FIXED_SEEDS = [EXTENT.x];

/** @hime5 effect-three.test.math-parity.arrays */
const ARRAYS = [
  ["Int8Array", new Int8Array()],
  ["Uint8Array", new Uint8Array()],
  ["Uint8ClampedArray", new Uint8ClampedArray()],
  ["Int16Array", new Int16Array()],
  ["Uint16Array", new Uint16Array()],
  ["Int32Array", new Int32Array()],
  ["Uint32Array", new Uint32Array()],
  ["Float32Array", new Float32Array()],
] as const;

/** @hime5 effect-three.test.math-parity.coordinate */
const stepArb = integer({ min: -12, max: 12 }).map((step) => step / MATH_PLAN.quarter);

/** @hime5 effect-three.test.math-parity.point */
const planarArb = record({ x: stepArb, y: stepArb });

/** @hime5 effect-three.test.math-parity.boxes */
interface BoxCase {
  readonly first: Vec2;
  readonly second: Vec2;
  readonly third: Vec2;
  readonly fourth: Vec2;
}

const flat = (point: Vec2): Vector2 => new Vector2(point.x, point.y);

const isNear = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every(
      (value, index) =>
        Object.is(own[index], value) ||
        Math.abs((own[index] ?? Number.NaN) - value) <= MATH_PLAN.tolerance,
    ),
  );

const corners = (box: Readonly<{ min: Vec2; max: Vec2 }>): readonly number[] => [
  box.min.x,
  box.min.y,
  box.max.x,
  box.max.y,
];

const changeBox = ({ first, second, third, fourth }: BoxCase): boolean => {
  const own = createBox2().setFromPoints([first, second]);
  const upstream = new Box2().setFromPoints([flat(first), flat(second)]);
  const other = createBox2().setFromCenterAndSize(third, EXTENT);
  const upstreamOther = new Box2().setFromCenterAndSize(flat(third), flat(EXTENT));
  const pairs = [
    [own.clone().intersect(other), upstream.clone().intersect(upstreamOther)],
    [own.clone().union(other), upstream.clone().union(upstreamOther)],
    [own.clone().expandByPoint(fourth), upstream.clone().expandByPoint(flat(fourth))],
    [own.clone().expandByVector(third), upstream.clone().expandByVector(flat(third))],
    [own.clone().expandByScalar(-EXTENT.x), upstream.clone().expandByScalar(-EXTENT.x)],
    [own.clone().translate(fourth), upstream.clone().translate(flat(fourth))],
    [own.clone().makeEmpty(), upstream.clone().makeEmpty()],
  ] as const;
  return pipe(
    pairs,
    EffArray.every(([mine, theirs]) => {
      const expected = corners(theirs);
      return isNear(corners(mine), expected);
    }),
  );
};

const measureBox = ({ first, second, third, fourth }: BoxCase): boolean => {
  const own = createBox2({ min: first, max: second });
  const upstream = new Box2(flat(first), flat(second));
  const other = { min: third, max: fourth };
  const upstreamOther = new Box2(flat(third), flat(fourth));
  const center = upstream.getCenter(new Vector2());
  const size = upstream.getSize(new Vector2());
  const clamped = upstream.clampPoint(flat(third), new Vector2());
  const ratio = upstream.getParameter(flat(third), new Vector2());
  return (
    own.isEmpty() === upstream.isEmpty() &&
    own.containsPoint(third) === upstream.containsPoint(flat(third)) &&
    own.containsBox(other) === upstream.containsBox(upstreamOther) &&
    own.intersectsBox(other) === upstream.intersectsBox(upstreamOther) &&
    own.equals(other) === upstream.equals(upstreamOther) &&
    isNear([own.getCenter().x, own.getCenter().y], [center.x, center.y]) &&
    isNear([own.getSize().x, own.getSize().y], [size.x, size.y]) &&
    isNear([own.clampPoint(third).x, own.clampPoint(third).y], [clamped.x, clamped.y]) &&
    isNear([own.getParameter(third).x, own.getParameter(third).y], [ratio.x, ratio.y]) &&
    isNear([own.distanceToPoint(third)], [upstream.distanceToPoint(flat(third))])
  );
};

const isSameNumbers = (seed: number): boolean => {
  const random = createSeededRandom(seed);
  const first = MathUtils.seededRandom(seed);
  const upstream = [first, MathUtils.seededRandom(), MathUtils.seededRandom()];
  return isNear([random(), random(), random()], upstream);
};

const isSameComponents = (value: number): boolean =>
  pipe(
    ARRAYS,
    EffArray.every(([format, array]) =>
      isNear(
        [normalizeComponent(value, format), denormalizeComponent(value, format)],
        [MathUtils.normalize(value, array), MathUtils.denormalize(value, array)],
      ),
    ),
  );

const isSameTurn = (
  { first, second }: BoxCase,
  order: (typeof MATH_PLAN.orders)[number],
): boolean => {
  const upstream = new Quaternion();
  MathUtils.setQuaternionFromProperEuler(upstream, first.x, first.y, second.x, order);
  const own = quatFromProperEuler([first.x, first.y, second.x], order);
  return isNear([own.x, own.y, own.zz, own.ww], [upstream.x, upstream.y, upstream.z, upstream.w]);
};

oracleProperty({
  id: "effect-three.math.box2-and-math-utils-match-three",
  owns: [
    "src/math/mutable-box2.ts#createBox2",
    "src/math/random.ts#createSeededRandom",
    "src/math/random.ts#createUuid",
    "src/math/components.ts#normalizeComponent",
    "src/math/components.ts#denormalizeComponent",
    "src/math/proper-euler.ts#quatFromProperEuler",
    "src/math/utils.ts#isPowerOfTwo",
  ],
  law: {
    statement:
      "Planar boxes, seeded random numbers, packed components and proper Euler angles match three@0.188.0.",
    authority: "three@0.188.0 Box2 and MathUtils",
    limits: "Coordinates in [-3, 3]; any 32-bit seed.",
  },
  histories: {
    arbitrary: record({
      boxes: record({ first: planarArb, second: planarArb, third: planarArb, fourth: planarArb }),
      order: constantFrom(...MATH_PLAN.orders),
      seed: integer(),
    }),
    runs: MATH_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ boxes, order, seed }, observe) => {
    observe("changed box", changeBox(boxes));
    observe("measured box", measureBox(boxes));
    observe("seeded random", isSameNumbers(seed));
    observe("components", isSameComponents(boxes.first.x));
    observe("proper Euler", isSameTurn(boxes, order));
    observe("power of two", isPowerOfTwo(seed) === MathUtils.isPowerOfTwo(seed));
    const random = createSeededRandom(seed);
    observe("uuid", MATH_PLAN.uuid.test(createUuid(random)));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three math", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
