import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { double, integer, record, tuple } from "fast-check";
import { Box3, Matrix3, Matrix4, Plane, Quaternion, Ray, Sphere, Vector3 } from "three";
import { Capsule } from "three/addons/math/Capsule.js";
import { OBB } from "three/addons/math/OBB.js";

import {
  mat3FromMat4,
  mat4Compose,
  quatFromAxisAngle,
  vec3Normalize,
  vec3ToArray,
} from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

import {
  capsule,
  capsuleCenter,
  capsuleIntersectsBox,
  capsuleTranslate,
  obb,
  obbApplyMat4,
  obbClampPoint,
  obbContainsPoint,
  obbFromBox3,
  obbIntersectRay,
  obbIntersectsBox3,
  obbIntersectsObb,
  obbIntersectsPlane,
  obbIntersectsSphere,
  obbSize,
} from "./index.ts";

/** @hime5 effect-three.test.solids-parity.plan */
const PLAN = { tolerance: 1e-6, runs: 400, quarter: 4, far: 1000 } as const;

/** @hime5 effect-three.test.solids-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.solids-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.solids-parity.place */
const placeArb = record({
  x: double({ min: -3, max: 3, noNaN: true }),
  y: double({ min: -3, max: 3, noNaN: true }),
  zz: double({ min: -3, max: 3, noNaN: true }),
});

/** @hime5 effect-three.test.solids-parity.extent */
const extentArb = record({
  x: double({ min: 0.2, max: 2, noNaN: true }),
  y: double({ min: 0.2, max: 2, noNaN: true }),
  zz: double({ min: 0.2, max: 2, noNaN: true }),
});

/** @hime5 effect-three.test.solids-parity.axis */
const axisArb = record({
  x: integer({ min: 1, max: 4 }),
  y: integer({ min: -4, max: 4 }),
  zz: integer({ min: -4, max: 4 }),
});

/** @hime5 effect-three.test.solids-parity.case */
const caseArb = record({
  places: tuple(placeArb, placeArb, placeArb),
  extents: tuple(extentArb, extentArb),
  axes: tuple(axisArb, axisArb),
  angle: double({ min: -3, max: 3, noNaN: true }),
  radius: double({ min: 0.1, max: 2, noNaN: true }),
});

/** @hime5 effect-three.test.solids-parity.plan-shape */
interface SolidCase {
  readonly places: readonly [Vec3, Vec3, Vec3];
  readonly extents: readonly [Vec3, Vec3];
  readonly axes: readonly [Vec3, Vec3];
  readonly angle: number;
  readonly radius: number;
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
const vector = (point: Vec3): Vector3 => new Vector3(point.x, point.y, point.zz);

const threePose = (at: Vec3, axis: Vec3, rest: Readonly<{ angle: number; scale: Vec3 }>): Matrix4 =>
  new Matrix4().compose(
    vector(at),
    new Quaternion().setFromAxisAngle(vector(axis).normalize(), rest.angle),
    vector(rest.scale),
  );

/** @hime5 effect-three.test.solids-parity.unit-scale */
const UNIT_SCALE = { x: FIRST_SEED, y: FIRST_SEED, zz: FIRST_SEED };

/** @hime5 effect-three.test.solids-parity.posed */
interface PosedBoxes {
  readonly own: ReturnType<typeof obb>;
  readonly upstream: OBB;
}

const posed = ({ angle, axes, extents, places }: SolidCase, slot: number): PosedBoxes => {
  const at = places[slot] ?? UNIT_SCALE;
  const axis = axes[slot] ?? UNIT_SCALE;
  const size = extents[slot] ?? UNIT_SCALE;
  const turn = quatFromAxisAngle(vec3Normalize(axis), angle);
  const pose = threePose(at, axis, { angle, scale: UNIT_SCALE });
  const own = mat4Compose(at, turn, UNIT_SCALE);
  return {
    own: obb(at, size, mat3FromMat4(own)),
    upstream: new OBB(vector(at), vector(size), new Matrix3().setFromMatrix4(pose)),
  };
};

const boxNumbers = ({ center, halfSize, rotation }: ReturnType<typeof obb>): readonly number[] =>
  [vec3ToArray(center), vec3ToArray(halfSize), rotation].flat();

const upstreamNumbers = ({ center, halfSize, rotation }: OBB): readonly number[] =>
  [center.toArray(), halfSize.toArray(), rotation.elements].flat();

const compareMoves = (plan: SolidCase): Readonly<Record<string, boolean>> => {
  const { own, upstream } = posed(plan, FIRST_SEED - FIRST_SEED);
  const [, at, point] = plan.places;
  const [, axis] = plan.axes;
  const [, size] = plan.extents;
  const scale = { ...size, x: size.x * Math.sign(plan.angle + Number.MIN_VALUE) };
  const turn = quatFromAxisAngle(vec3Normalize(axis), plan.angle);
  const matrix = mat4Compose(at, turn, scale);
  const moved = upstream.clone().applyMatrix4(threePose(at, axis, { angle: plan.angle, scale }));
  return {
    size: isClose(vec3ToArray(obbSize(own)), upstream.getSize(new Vector3()).toArray()),
    clamped: isClose(
      vec3ToArray(obbClampPoint(own, point)),
      upstream.clampPoint(vector(point), new Vector3()).toArray(),
    ),
    moved: isClose(boxNumbers(obbApplyMat4(own, matrix)), upstreamNumbers(moved)),
  };
};

/** @hime5 effect-three.test.solids-parity.plain-boxes */
interface PlainBoxes {
  readonly own: Parameters<typeof obbFromBox3>[0];
  readonly upstream: Box3;
}

const boxOf = ({ extents, places }: SolidCase): PlainBoxes => {
  const [, corner] = places;
  const [size] = extents;
  const max = { x: corner.x + size.x, y: corner.y + size.y, zz: corner.zz + size.zz };
  return { own: { min: corner, max }, upstream: new Box3(vector(corner), vector(max)) };
};

const rayHit = (plan: SolidCase): boolean => {
  const { own, upstream } = posed(plan, FIRST_SEED - FIRST_SEED);
  const [, axis] = plan.axes;
  const [from] = EffArray.reverse(plan.places);
  const direction = vec3Normalize(axis);
  const hit = upstream.intersectRay(new Ray(vector(from), vector(direction)), new Vector3());
  const mine = obbIntersectRay(own, { origin: from, direction });
  return isClose(
    Option.match(mine, { onNone: () => [PLAN.far], onSome: (point) => vec3ToArray(point) }),
    Option.fromNullishOr(hit).pipe(
      Option.match({ onNone: () => [PLAN.far], onSome: (point) => point.toArray() }),
    ),
  );
};

const compareMeetings = (plan: SolidCase): Readonly<Record<string, boolean>> => {
  const { own, upstream } = posed(plan, FIRST_SEED - FIRST_SEED);
  const other = posed(plan, FIRST_SEED);
  const box = boxOf(plan);
  const [at] = EffArray.reverse(plan.places);
  const [axis] = plan.axes;
  const normal = vec3Normalize(axis);
  return {
    contains: obbContainsPoint(own, at) === upstream.containsPoint(vector(at)),
    box: obbIntersectsBox3(own, box.own) === upstream.intersectsBox3(box.upstream),
    fromBox: isClose(
      boxNumbers(obbFromBox3(box.own)),
      upstreamNumbers(new OBB().fromBox3(box.upstream)),
    ),
    other: obbIntersectsObb(own, other.own) === upstream.intersectsOBB(other.upstream),
    sphere:
      obbIntersectsSphere(own, { center: at, radius: plan.radius }) ===
      upstream.intersectsSphere(new Sphere(vector(at), plan.radius)),
    plane:
      obbIntersectsPlane(own, { normal, constant: plan.angle }) ===
      upstream.intersectsPlane(new Plane(vector(normal), plan.angle)),
    ray: rayHit(plan),
  };
};

const compareCapsules = (plan: SolidCase): Readonly<Record<string, boolean>> => {
  const [start, end, offset] = plan.places;
  const own = capsuleTranslate(capsule(start, end, plan.radius), offset);
  const upstream = new Capsule(vector(start), vector(end), plan.radius).translate(vector(offset));
  const box = boxOf(plan);
  const plain = capsule();
  const plainUpstream = new Capsule();
  return {
    center: isClose(vec3ToArray(capsuleCenter(own)), upstream.getCenter(new Vector3()).toArray()),
    capsuleBox: capsuleIntersectsBox(own, box.own) === upstream.intersectsBox(box.upstream),
    plain: isClose(
      [vec3ToArray(plain.start), vec3ToArray(plain.end), plain.radius].flat(),
      [plainUpstream.start.toArray(), plainUpstream.end.toArray(), plainUpstream.radius].flat(),
    ),
  };
};

const compare = (plan: SolidCase): Readonly<Record<string, boolean>> => ({
  ...compareMoves(plan),
  ...compareMeetings(plan),
  ...compareCapsules(plan),
});

oracleProperty({
  id: "effect-three.math.solids-match-three",
  owns: [
    "src/math/solids/capsule.ts#capsuleIntersectsBox",
    "src/math/solids/obb.ts#obbApplyMat4",
    "src/math/solids/obb.ts#obbClampPoint",
    "src/math/solids/obb.ts#obbIntersectRay",
    "src/math/solids/obb.ts#obbIntersectsObb",
    "src/math/solids/obb.ts#obbIntersectsPlane",
  ],
  law: {
    statement: "Oriented boxes and capsules move, clamp and meet other shapes as in three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/math OBB.js and Capsule.js",
    limits: "Half sizes from 0.2 to 2 and centers within 3 units of the origin.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three solid", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
