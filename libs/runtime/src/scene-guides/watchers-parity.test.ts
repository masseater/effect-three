import { createOctree, vec3 } from "@effect-three/math/math";
import { createRectAreaLight } from "@effect-three/shading/lights";
import { createFloat32BufferAttribute } from "@effect-three/spatial/geometry";
import { createBone, createMesh, createObject3D } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { boolean, constantFrom, integer, record } from "fast-check";
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Object3D,
  RectAreaLight,
  Skeleton,
  SkinnedMesh,
  Triangle,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import type { GeometryGroup } from "three";

import { animationClip, createIkSolver, vectorKeyframeTrack } from "#/animation/index.ts";

import {
  createAnimationPathHelper,
  createIkHelper,
  createOctreeHelper,
  createPhysicsHelper,
  createRectAreaLightHelper,
  createSoundConeHelper,
  createVertexNormalsHelper,
  createVertexTangentsHelper,
} from "./index.ts";

const [
  { AnimationPathHelper },
  { OctreeHelper },
  { PositionalAudioHelper },
  { RapierHelper },
  { RectAreaLightHelper },
  { VertexNormalsHelper },
  { VertexTangentsHelper },
  { Octree },
  { CCDIKHelper },
] = await Promise.all([
  import("three/addons/helpers/AnimationPathHelper.js"),
  import("three/addons/helpers/OctreeHelper.js"),
  import("three/addons/helpers/PositionalAudioHelper.js"),
  import("three/addons/helpers/RapierHelper.js"),
  import("three/addons/helpers/RectAreaLightHelper.js"),
  import("three/addons/helpers/VertexNormalsHelper.js"),
  import("three/addons/helpers/VertexTangentsHelper.js"),
  import("three/addons/math/Octree.js"),
  import("three/addons/animation/CCDIKSolver.js"),
]);

/** @hime5 effect-three.test.helper-watchers.plan */
const PLAN = {
  tolerance: 2e-3,
  runs: 150,
  grain: 8,
  rows: 9,
  size: 3,
  channels: 4,
  ground: 0,
} as const;

/** @hime5 effect-three.test.helper-watchers.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.helper-watchers.seeds */
const FIXED_SEEDS = [FIRST_SEED];

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

/** @hime5 effect-three.test.helper-watchers.step */
const stepHistory = integer({ min: -24, max: 24 }).map((step) => step / PLAN.grain);

/** @hime5 effect-three.test.helper-watchers.size */
const sizeHistory = integer({ min: 1, max: 24 }).map((step) => step / PLAN.grain);

/** @hime5 effect-three.test.helper-watchers.cones */
const CONES = { narrow: 30, wide: 90, whole: 360 } as const;

/** @hime5 effect-three.test.helper-watchers.case */
const caseArb = record({
  x: stepHistory,
  y: stepHistory,
  zz: stepHistory,
  size: sizeHistory,
  width: sizeHistory,
  color: constantFrom("#ff0000", "#3366cc", "#ffffff"),
  inner: constantFrom(...EffRecord.values(CONES)),
  outer: constantFrom(CONES.wide, CONES.whole),
  divisions: integer({ min: 1, max: 9 }),
  isTinted: boolean(),
});

type Case = Parameters<Parameters<typeof caseArb.map>[0]>[0];

/** @hime5 effect-three.test.helper-watchers.seen */
interface Seen {
  readonly matrixWorld: { readonly elements: Iterable<number> };
}

const propertyOf = (holder: unknown, names: readonly string[]): unknown => {
  let value = holder;
  for (const name of names) {
    if (!Predicate.hasProperty(value, name)) {
      return PLAN.ground;
    }
    value = value[name];
  }
  return value;
};

const rowsOf = (node: unknown, name: string): readonly number[] => {
  const rows = propertyOf(node, ["geometry", "attributes", name, "array"]);
  if (rows instanceof Float32Array) {
    return [...rows];
  }
  return [];
};

const tintOf = (node: unknown, channels: readonly string[]): readonly number[] =>
  EffArray.map((channel: string) => Number(propertyOf(node, ["material", "color", channel])))(
    channels,
  );

const stateOf = (node: Seen, channels: readonly string[]): readonly number[] => [
  ...node.matrixWorld.elements,
  ...rowsOf(node, "position"),
  ...rowsOf(node, "color"),
  ...tintOf(node, channels),
];

type OwnNode = Readonly<Pick<ReturnType<typeof createObject3D>, "traverse" | "updateMatrixWorld">>;

type UpstreamNode = Readonly<Pick<Object3D, "traverse" | "updateMatrixWorld">>;

const sameTree = (own: OwnNode, upstream: UpstreamNode): boolean => {
  const mine: number[] = [];
  const theirs: number[] = [];
  own.updateMatrixWorld(true);
  upstream.updateMatrixWorld(true);
  own.traverse((node) => {
    mine.push(...stateOf(node, ["red", "green", "blue"]));
  });
  upstream.traverse((node) => {
    theirs.push(...stateOf(node, ["r", "g", "b"]));
  });
  return isClose(mine, theirs);
};

/** @hime5 effect-three.test.helper-watchers.roots */
interface Roots {
  readonly own: ReturnType<typeof createObject3D>;
  readonly upstream: Object3D;
}

const rootsOf = ({ size, x, y, zz }: Case): Roots => {
  const own = createObject3D();
  const upstream = new Object3D();
  own.position.set(x, y, zz);
  upstream.position.set(x, y, zz);
  own.rotation.set(y, x);
  upstream.rotation.set(y, x, PLAN.ground);
  own.scale.setScalar(size);
  upstream.scale.setScalar(size);
  return { own, upstream };
};

const rowsFrom = ({ width, x, y, zz }: Case, count: number): readonly number[] =>
  EffArray.makeBy(count * PLAN.size, (order) => Math.sin(order * width + x) * (order + y) + zz);

const shapesOf = (plan: Case): Readonly<Record<string, readonly number[]>> => {
  const places = rowsFrom(plan, PLAN.rows);
  return { position: places, normal: EffArray.reverse(places), tangent: EffArray.reverse(places) };
};

const ownMesh = (plan: Case): ReturnType<typeof createMesh> => {
  const mesh = createMesh();
  for (const [name, rows] of EffRecord.toEntries(shapesOf(plan))) {
    const packed = createFloat32BufferAttribute(Float32Array.from(rows), PLAN.size);
    mesh.geometry.setAttribute(name, packed);
  }
  return mesh;
};

const upstreamMesh = (plan: Case): Mesh => {
  const mesh = new Mesh(new BufferGeometry());
  for (const [name, rows] of EffRecord.toEntries(shapesOf(plan))) {
    mesh.geometry.setAttribute(name, new Float32BufferAttribute(rows, PLAN.size));
  }
  return mesh;
};

const sameVectors = (plan: Case): boolean => {
  const { own, upstream } = rootsOf(plan);
  const mesh = ownMesh(plan);
  const theirs = upstreamMesh(plan);
  own.add(mesh).updateMatrixWorld(true);
  upstream.add(theirs).updateMatrixWorld(true);
  const { color, size } = plan;
  const tint = new Color(color).getHex();
  const normals = new VertexNormalsHelper(theirs, size, tint);
  const tangents = new VertexTangentsHelper(theirs, size, tint);
  return (
    sameTree(createVertexNormalsHelper(mesh, { color, size }), normals) &&
    sameTree(createVertexTangentsHelper(mesh, { color, size }), tangents)
  );
};

const corner = (rows: readonly number[], order: number): Corner => {
  const { x, y, z: depth } = new Vector3().fromArray([...rows], order * PLAN.size);
  return vec3(x, y, depth);
};

type Corner = ReturnType<typeof vec3>;

/** @hime5 effect-three.test.helper-watchers.corner-order */
const CORNERS = { first: 0, second: 1, third: 2 } as const;

const triangleOf = (rows: readonly number[]): Parameters<typeof createOctree>[0][number] => ({
  first: corner(rows, CORNERS.first),
  second: corner(rows, CORNERS.second),
  third: corner(rows, CORNERS.third),
});

const upstreamCorner = ({ x, y, zz }: Corner): Vector3 => new Vector3(x, y, zz);

const cornersOf = (plan: Case): readonly (readonly number[])[] =>
  EffArray.chunksOf(rowsFrom(plan, PLAN.rows * PLAN.size), PLAN.rows);

/** @hime5 effect-three.test.helper-watchers.octree-limits */
const OCTREE_LIMITS = { trianglesPerLeaf: 2, maxLevel: 2 } as const;

const sameOctree = (plan: Case): boolean => {
  const tree = Object.assign(new Octree(), OCTREE_LIMITS);
  const triangles = EffArray.map(triangleOf)(cornersOf(plan));
  for (const { first, second, third } of triangles) {
    tree.addTriangle(
      new Triangle(upstreamCorner(first), upstreamCorner(second), upstreamCorner(third)),
    );
  }
  tree.build();
  const own = createOctreeHelper(createOctree(triangles, OCTREE_LIMITS), plan.color);
  return sameTree(own, new OctreeHelper(tree, plan.color));
};

type Span = Readonly<GeometryGroup>;

const spansOf = (spans: readonly Span[]): readonly number[] =>
  EffArray.flatMap(({ count, start }: Span) => [start, count])(spans);

type Sound = ConstructorParameters<typeof PositionalAudioHelper>[0];

const isSound = (value: unknown): value is Sound => Predicate.hasProperty(value, "panner");

const sameSoundCone = (plan: Case): boolean => {
  const sound = { panner: { coneInnerAngle: plan.inner, coneOuterAngle: plan.outer } };
  const { divisions, width } = plan;
  const own = createSoundConeHelper(sound, {
    innerDivisions: divisions,
    outerDivisions: divisions,
    range: width,
  });
  if (!isSound(sound)) {
    return false;
  }
  const upstream = new PositionalAudioHelper(sound, width, divisions, divisions);
  const isDrawn = ({ materialIndex }: Span): boolean =>
    materialIndex !== PLAN.ground || plan.inner !== plan.outer;
  const drawn = pipe(upstream.geometry.groups, EffArray.filter(isDrawn));
  return isClose(spansOf(own.geometry.groups), spansOf(drawn)) && sameTree(own, upstream);
};

const sameRectLight = (plan: Case): boolean => {
  const { own, upstream } = rootsOf(plan);
  const shape = { height: plan.size, intensity: plan.divisions, width: plan.width };
  const light = createRectAreaLight({ color: plan.color, ...shape });
  const theirs = new RectAreaLight(plan.color, shape.intensity, shape.width, shape.height);
  const tint = EffArray.filter(["#808080"], () => plan.isTinted);
  own.add(light);
  own.add(createRectAreaLightHelper(light, ...tint));
  upstream.add(theirs);
  upstream.add(new RectAreaLightHelper(theirs, ...tint));
  return sameTree(own, upstream);
};

type World = ConstructorParameters<typeof RapierHelper>[0];

const isWorld = (value: unknown): value is World => Predicate.hasProperty(value, "debugRender");

const samePhysics = (plan: Case): boolean => {
  const colors = Float32Array.from(rowsFrom(plan, PLAN.channels));
  const vertices = Float32Array.from(rowsFrom(plan, PLAN.size));
  const world = {
    debugRender: (): { readonly colors: Float32Array; readonly vertices: Float32Array } => ({
      colors,
      vertices,
    }),
  };
  const own = createPhysicsHelper(world);
  if (!isWorld(world)) {
    return false;
  }
  const upstream = new RapierHelper(world);
  own.update();
  upstream.update();
  return sameTree(own, upstream);
};

/** @hime5 effect-three.test.helper-watchers.own-duration */
const OWN_DURATION = -1;

const ownPath = (plan: Case, times: readonly number[]): OwnNode => {
  const { own } = rootsOf(plan);
  const box = createObject3D();
  const walk = animationClip("walk", [
    vectorKeyframeTrack(`${box.uuid}.position`, times, { values: rowsFrom(plan, PLAN.rows) }),
  ]);
  const { color, divisions } = plan;
  return own.add(box, createAnimationPathHelper(walk, box, { color, divisions }));
};

const upstreamPath = (plan: Case, times: readonly number[]): UpstreamNode => {
  const { upstream } = rootsOf(plan);
  const box = new Object3D();
  const places = [...rowsFrom(plan, PLAN.rows)];
  const walk = new AnimationClip("walk", OWN_DURATION, [
    new VectorKeyframeTrack(`${box.uuid}.position`, [...times], places),
  ]);
  const { color, divisions } = plan;
  return upstream.add(box, new AnimationPathHelper(upstream, walk, box, { color, divisions }));
};

const samePath = (plan: Case): boolean => {
  const times = EffArray.makeBy(PLAN.rows, (key) => key * plan.width);
  return sameTree(ownPath(plan, times), upstreamPath(plan, times));
};

/** @hime5 effect-three.test.helper-watchers.chain */
const CHAIN = { effector: 1, links: [{ index: 2 }, { index: 3 }], target: 0 };

/** @hime5 effect-three.test.helper-watchers.joints */
const JOINTS = 4;

const ownLimb = (plan: Case): OwnNode => {
  const { own } = rootsOf(plan);
  const bones = EffArray.makeBy(JOINTS, () => createBone());
  for (const [order, bone] of bones.entries()) {
    bone.position.copy(corner(rowsFrom(plan, JOINTS), order));
    own.add(bone);
  }
  own.updateMatrixWorld(true);
  return createIkHelper(own, createIkSolver(bones, [CHAIN]), plan.size);
};

const upstreamLimb = (plan: Case): UpstreamNode => {
  const { upstream } = rootsOf(plan);
  const mesh = new SkinnedMesh(new BufferGeometry());
  const bones = EffArray.makeBy(JOINTS, () => new Bone());
  for (const [order, bone] of bones.entries()) {
    bone.position.fromArray([...rowsFrom(plan, JOINTS)], order * PLAN.size);
    mesh.add(bone);
  }
  upstream.add(mesh).updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return new CCDIKHelper(mesh, [CHAIN], plan.size);
};

const compare = (plan: Case): Readonly<Record<string, boolean>> => ({
  light: sameRectLight(plan),
  limb: sameTree(ownLimb(plan), upstreamLimb(plan)),
  octree: sameOctree(plan),
  path: samePath(plan),
  physics: samePhysics(plan),
  sound: sameSoundCone(plan),
  vectors: sameVectors(plan),
});

oracleProperty({
  id: "effect-three.helpers.watchers-like-three",
  owns: [
    "src/scene-guides/animation-path-helper.ts#createAnimationPathHelper",
    "src/scene-guides/ik-helper.ts#createIkHelper",
    "src/scene-guides/light-guides/rect-area-light-helper.ts#createRectAreaLightHelper",
    "src/scene-guides/octree-helper.ts#createOctreeHelper",
    "src/scene-guides/physics-helper.ts#createPhysicsHelper",
    "src/scene-guides/sound-cone-helper.ts#createSoundConeHelper",
    "src/scene-guides/vertex-vectors.ts#createVertexNormalsHelper",
    "src/scene-guides/vertex-vectors.ts#createVertexTangentsHelper",
  ],
  law: {
    statement:
      "Helpers that follow another object have the vertices, colors and matrices of three.",
    authority: "three@0.188.0 examples/jsm/helpers",
    limits: "Uniform positive scales; drawing them is not compared.",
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
        Option.fromUndefinedOr(differs(checkpoint, "figure", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
