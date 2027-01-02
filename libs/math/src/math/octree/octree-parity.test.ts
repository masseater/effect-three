import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, double, record } from "fast-check";
import { Box3, Ray, Sphere, Triangle, Vector3 } from "three";
import { Capsule } from "three/addons/math/Capsule.js";
import { Octree } from "three/addons/math/Octree.js";

import type { Triangle as OwnTriangle } from "#/math/bounds.ts";
import { vec3Add, vec3Normalize, vec3Scale, vec3ToArray } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import { createOctree } from "./index.ts";

/** @hime5 effect-three.test.octree-parity.plan */
const PLAN = {
  tolerance: 1e-9,
  runs: 200,
  far: 1000,
  leaf: 4,
  depth: 3,
  shrink: 0.1,
  across: { x: 0.61, y: 0.13, zz: 0.07 },
  along: { x: 0.11, y: 0.57, zz: 0.23 },
} as const;

/** @hime5 effect-three.test.octree-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.octree-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.octree-parity.coordinate */
const coordinateArb = double({ min: -4, max: 4, noNaN: true });

/** @hime5 effect-three.test.octree-parity.place */
const placeArb = record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb });

/** @hime5 effect-three.test.octree-parity.size */
const sizeArb = double({ min: 0.1, max: 2, noNaN: true });

/** @hime5 effect-three.test.octree-parity.case */
const caseArb = record({
  cloud: array(record({ first: placeArb, second: placeArb, third: placeArb }), {
    minLength: 1,
    maxLength: 60,
  }),
  origin: placeArb,
  reach: placeArb,
  direction: record({
    x: double({ min: 1, max: 4, noNaN: true }),
    y: coordinateArb,
    zz: coordinateArb,
  }),
  size: sizeArb,
});

/** @hime5 effect-three.test.octree-parity.plan-shape */
interface OctreeCase {
  readonly cloud: readonly OwnTriangle[];
  readonly origin: Vec3;
  readonly reach: Vec3;
  readonly direction: Vec3;
  readonly size: number;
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

const vector = ({ x, y, zz }: Vec3): Vector3 => new Vector3(x, y, zz);

const ownCorners = EffArray.flatMap(({ first, second, third }: OwnTriangle) => [
  ...vec3ToArray(first),
  ...vec3ToArray(second),
  ...vec3ToArray(third),
]);

const theirCorners = (triangles: readonly Triangle[]): readonly number[] =>
  EffArray.flatMap((triangle: Triangle) =>
    [triangle.a.toArray(), triangle.b.toArray(), triangle.c.toArray()].flat(),
  )(triangles);

const shrink = EffArray.map(({ first, second, third }: OwnTriangle, index: number) => {
  const corner = vec3Add(first, {
    x: Math.sin(index + PLAN.leaf),
    y: Math.cos(index),
    zz: Math.sin(index * index + PLAN.depth),
  });
  return {
    first: corner,
    second: vec3Add(vec3Add(corner, vec3Scale(second, PLAN.shrink)), PLAN.across),
    third: vec3Add(vec3Add(corner, vec3Scale(third, PLAN.shrink)), PLAN.along),
  };
});

const ownContact = Option.match({
  onNone: () => [PLAN.far],
  onSome: ({ depth, normal }: Readonly<{ depth: number; normal: Vec3 }>) => [
    depth,
    ...vec3ToArray(normal),
  ],
});

const theirContact = (
  contact: Readonly<{ normal: Vector3; depth: number }> | false,
): readonly number[] => {
  if (contact === false) {
    return [PLAN.far];
  }
  return [contact.depth, contact.normal.toArray()].flat();
};

const growUpstream = (cloud: readonly OwnTriangle[]): Octree => {
  const tree = new Octree();
  tree.trianglesPerLeaf = PLAN.leaf;
  tree.maxLevel = PLAN.depth;
  for (const { first, second, third } of cloud) {
    tree.addTriangle(new Triangle(vector(first), vector(second), vector(third)));
  }
  return tree.build();
};

const compareRay = (
  own: ReturnType<typeof createOctree>,
  tree: Octree,
  { direction, origin }: OctreeCase,
): boolean => {
  const ray = { origin, direction: vec3Normalize(direction) };
  const hit = tree.rayIntersect(new Ray(vector(ray.origin), vector(ray.direction)));
  const mine = own.intersectRay(ray).pipe(
    Option.match({
      onNone: () => [PLAN.far],
      onSome: ({ distance, position, triangle }) => [
        distance,
        ...vec3ToArray(position),
        ...ownCorners([triangle]),
      ],
    }),
  );
  if (hit === false) {
    return isClose(mine, [PLAN.far]);
  }
  return isClose(mine, [hit.distance, hit.position.toArray(), theirCorners([hit.triangle])].flat());
};

const compareShapes = (
  own: ReturnType<typeof createOctree>,
  tree: Octree,
  { origin, reach, size }: OctreeCase,
): Readonly<Record<string, boolean>> => {
  const box = { min: origin, max: vec3Add(origin, { x: size, y: size, zz: size }) };
  const upstreamBox = new Box3(vector(box.min), vector(box.max));
  const sphere = new Sphere(vector(origin), size);
  const capsule = new Capsule(vector(origin), vector(reach), size);
  const found: Triangle[] = [];
  tree.getCapsuleTriangles(capsule, found);
  return {
    box: isClose(ownContact(own.intersectBox(box)), theirContact(tree.boxIntersect(upstreamBox))),
    sphere: isClose(
      ownContact(own.intersectSphere({ center: origin, radius: size })),
      theirContact(tree.sphereIntersect(sphere)),
    ),
    capsule: isClose(
      ownContact(own.intersectCapsule({ start: origin, end: reach, radius: size })),
      theirContact(tree.capsuleIntersect(capsule)),
    ),
    touched: isClose(
      ownCorners(own.capsuleTriangles({ start: origin, end: reach, radius: size })),
      theirCorners(found),
    ),
  };
};

const compare = (plan: OctreeCase): Readonly<Record<string, boolean>> => {
  const cloud = shrink(plan.cloud);
  const own = createOctree(cloud, { trianglesPerLeaf: PLAN.leaf, maxLevel: PLAN.depth });
  const tree = growUpstream(cloud);
  return { ray: compareRay(own, tree, plan), ...compareShapes(own, tree, plan) };
};

oracleProperty({
  id: "effect-three.math.octree-matches-three",
  owns: [
    "src/math/octree/octree.ts#createOctree",
    "src/math/octree/segment-gap.ts#closestBetweenSegments",
    "src/math/octree/triangle-box.ts#box3IntersectsTriangle",
    "src/math/octree/triangle-contact.ts#boxContact",
    "src/math/octree/triangle-contact.ts#capsuleContact",
    "src/math/octree/triangle-contact.ts#sphereContact",
  ],
  law: {
    statement:
      "An octree of triangles answers ray, sphere, box and capsule queries like three@0.188.0, in the same triangle order.",
    authority: "three@0.188.0 examples/jsm/math/Octree.js",
    limits: "Up to 60 small random triangles with a leaf size of 4 and a depth of 3.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three octree", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
