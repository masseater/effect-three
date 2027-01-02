import { vec3 } from "@effect-three/math/math";
import { createBone, createObject3D } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { boolean, constantFrom, integer, record, tuple } from "fast-check";
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Euler,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { CCDIKSolver } from "three/addons/animation/CCDIKSolver.js";
import {
  retarget,
  retargetClip as upstreamRetargetClip,
} from "three/addons/utils/SkeletonUtils.js";

import { animationClip, quaternionKeyframeTrack, vectorKeyframeTrack } from "#/animation/index.ts";

import { createIkSolver, retargetClip, retargetPose } from "./index.ts";

/** @hime5 effect-three.test.animation-limbs.plan */
const PLAN = { tolerance: 4e-3, runs: 200, frames: 6, grain: 16, ground: 0 } as const;

/** @hime5 effect-three.test.animation-limbs.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.animation-limbs.seeds */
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

/** @hime5 effect-three.test.animation-limbs.angle */
const angleHistory = integer({ min: -11, max: 11 }).map((step) => step / PLAN.grain);

/** @hime5 effect-three.test.animation-limbs.reach */
const reachHistory = integer({ min: 5, max: 32 }).map((step) => step / PLAN.grain);

/** @hime5 effect-three.test.animation-limbs.turns */
const turnsHistory = tuple(angleHistory, angleHistory, angleHistory);

/** @hime5 effect-three.test.animation-limbs.blends */
const BLENDS = { slight: 0.25, half: 0.5, full: 1 };

/** @hime5 effect-three.test.animation-limbs.case */
const caseArb = record({
  first: turnsHistory,
  second: turnsHistory,
  third: turnsHistory,
  goal: tuple(reachHistory, reachHistory, angleHistory),
  shift: turnsHistory,
  spread: turnsHistory,
  length: reachHistory,
  iterations: integer({ min: 1, max: 5 }),
  limit: constantFrom("none", "axis", "angles"),
  blend: constantFrom(...EffRecord.values(BLENDS)),
  isSecondOn: boolean(),
  isKept: boolean(),
});

type Case = Parameters<Parameters<typeof caseArb.map>[0]>[0];

type Turns = Case["first"];

const turnsOf = ({ first, second, third }: Case): readonly Turns[] => [first, second, third, first];

const ownBones = (plan: Case, prefix: string): readonly ReturnType<typeof createBone>[] =>
  EffArray.map(([x, y, zz]: Readonly<Turns>, order: number) => {
    const bone = createBone({ name: `${prefix}${order}` });
    bone.position.set(PLAN.ground, plan.length, PLAN.ground);
    bone.rotation.set(x, y, { zz });
    return bone;
  })(turnsOf(plan));

const upstreamBones = (plan: Case, prefix: string): readonly Bone[] =>
  EffArray.map(([x, y, zz]: Readonly<Turns>, order: number) => {
    const bone = new Bone();
    bone.name = `${prefix}${order}`;
    bone.position.set(PLAN.ground, plan.length, PLAN.ground);
    bone.rotation.set(x, y, zz);
    return bone;
  })(turnsOf(plan));

type OwnRig = Required<Parameters<typeof retargetPose>[0]>;

const ownRig = (plan: Case, prefix: string): OwnRig => {
  const root = createObject3D();
  const bones = ownBones(plan, prefix);
  const parents = [root, ...bones];
  for (const [order, bone] of bones.entries()) {
    EffArray.get(parents, order).pipe(Option.map((parent) => parent.add(bone)));
  }
  root.position.set(...plan.shift);
  root.updateMatrixWorld(true);
  const boneInverses = EffArray.map(({ matrixWorld }: (typeof bones)[number]) =>
    matrixWorld.clone().invert().toImmutable(),
  )(bones);
  return { root, bones, boneInverses };
};

const upstreamRig = (plan: Case, prefix: string): SkinnedMesh => {
  const root = new SkinnedMesh(new BufferGeometry());
  const bones = upstreamBones(plan, prefix);
  const parents = [root, ...bones];
  for (const [order, bone] of bones.entries()) {
    EffArray.get(parents, order).pipe(Option.map((parent) => parent.add(bone)));
  }
  root.position.set(...plan.shift);
  root.updateMatrixWorld(true);
  root.bind(new Skeleton([...bones]));
  return root;
};

/** @hime5 effect-three.test.animation-limbs.placed */
interface Placed {
  readonly matrixWorld: { readonly elements: Iterable<number> };
}

const poseOf = (bones: readonly Placed[]): readonly number[] =>
  EffArray.flatMap(({ matrixWorld }: Placed) => EffArray.fromIterable(matrixWorld.elements))(bones);

const samePose = (own: readonly Placed[], upstream: readonly Placed[]): boolean =>
  isClose(poseOf(own), poseOf(upstream));

/** @hime5 effect-three.test.animation-limbs.angle-range */
const RANGE = {
  least: { x: -0.4, y: -0.2, zz: -0.3 },
  most: { x: 0.1, y: 0.5, zz: 0.3 },
} as const;

/** @hime5 effect-three.test.animation-limbs.hinge */
const HINGE = { x: 1, y: 0, zz: 0 } as const;

const upstreamVector = ({ x, y, zz }: ReturnType<typeof vec3>): Vector3 => new Vector3(x, y, zz);

/** @hime5 effect-three.test.animation-limbs.own-limits */
const OWN_LIMITS: Readonly<Record<string, object>> = {
  axis: { limitation: HINGE },
  angles: { rotationMin: RANGE.least, rotationMax: RANGE.most },
};

const upstreamLimits = (limit: string): object => {
  if (limit === "axis") {
    return { limitation: upstreamVector(HINGE) };
  }
  if (limit === "angles") {
    return { rotationMin: upstreamVector(RANGE.least), rotationMax: upstreamVector(RANGE.most) };
  }
  return {};
};

/** @hime5 effect-three.test.animation-limbs.chain */
const CHAIN = { effector: 3, maxAngle: 0.8, minAngle: 0.01, target: 4 } as const;

/** @hime5 effect-three.test.animation-limbs.link-order */
const LINKS = { near: 2, middle: 1, far: 0 } as const;

const linkOrder = EffRecord.values(LINKS);

const ownSolved = (plan: Case): readonly Placed[] => {
  const { bones } = ownRig(plan, "limb");
  const goal = createBone({ name: "goal" });
  goal.position.set(...plan.goal);
  goal.updateMatrixWorld(true);
  const links = EffArray.map((index: number) => ({
    index,
    isEnabled: index !== LINKS.middle || plan.isSecondOn,
    ...OWN_LIMITS[plan.limit],
  }))(linkOrder);
  createIkSolver([...bones, goal], [{ ...CHAIN, iterations: plan.iterations, links }]).update(
    plan.blend,
  );
  return bones;
};

const upstreamSolved = (plan: Case): readonly Placed[] => {
  const mesh = upstreamRig(plan, "limb");
  const bones = [...mesh.skeleton.bones];
  const goal = new Bone();
  goal.position.set(...plan.goal);
  goal.updateMatrixWorld(true);
  mesh.skeleton.bones.push(goal);
  const links = EffArray.map((index: number) => ({
    index,
    enabled: index !== LINKS.middle || plan.isSecondOn,
    ...upstreamLimits(plan.limit),
  }))(linkOrder);
  new CCDIKSolver(mesh, [{ ...CHAIN, iteration: plan.iterations, links }]).update(plan.blend);
  return bones;
};

/** @hime5 effect-three.test.animation-limbs.transfer */
const SHARED = { hip: "from0", names: { to0: "from0", to1: "from1", to2: "from2" } } as const;

const sourcePlan = (plan: Case): Case => ({ ...plan, first: plan.second, shift: plan.third });

const ownRetargeted = (plan: Case): readonly Placed[] => {
  const target = ownRig(plan, "to");
  retargetPose(target, ownRig(sourcePlan(plan), "from"), {
    ...SHARED,
    hipInfluence: vec3(...plan.spread),
    hipPosition: vec3(...plan.shift),
    isBonePositionKept: plan.isKept,
    isTargetMatrixUsed: plan.isSecondOn,
    scale: plan.length,
  });
  return target.bones;
};

const upstreamRetargeted = (plan: Case): readonly Placed[] => {
  const target = upstreamRig(plan, "to");
  const kept = { preserveBonePositions: plan.isKept };
  retarget(target, upstreamRig(sourcePlan(plan), "from"), {
    ...SHARED,
    ...kept,
    hipInfluence: new Vector3(...plan.spread),
    hipPosition: new Vector3(...plan.shift),
    scale: plan.length,
    useTargetMatrix: plan.isSecondOn,
  });
  return target.skeleton.bones;
};

/** @hime5 effect-three.test.animation-limbs.motion */
interface Motion {
  readonly times: number[];
  readonly turns: number[];
  readonly places: number[];
}

const motionOf = (plan: Case): Motion => {
  const times = EffArray.makeBy(PLAN.frames, (frame) => frame / PLAN.frames);
  const [x, y, zz] = plan.third;
  const turns = EffArray.flatMap((time: number) => {
    const angles = new Euler(x * time, y * time, zz * time);
    return new Quaternion().setFromEuler(angles).toArray();
  })(times);
  const places = EffArray.flatMap((time: number) => [time, plan.length, time * plan.length])(times);
  return { times, turns, places };
};

/** @hime5 effect-three.test.animation-limbs.rate */
const RATE = { fps: 12, unset: -1 } as const;

/** @hime5 effect-three.test.animation-limbs.track-rows */
interface TrackRows {
  readonly name: string;
  readonly times: Iterable<number>;
  readonly values: Iterable<number>;
}

const ownClip = (plan: Case): readonly TrackRows[] => {
  const { places, times, turns } = motionOf(plan);
  const walk = animationClip("walk", [
    quaternionKeyframeTrack("from1.quaternion", times, { values: turns }),
    vectorKeyframeTrack("from0.position", times, { values: places }),
  ]);
  const rigs = { source: ownRig(sourcePlan(plan), "from"), target: ownRig(plan, "to") };
  return retargetClip(rigs, walk, {
    ...SHARED,
    fps: RATE.fps,
    isFirstPositionOrigin: plan.isKept,
  }).tracks;
};

const upstreamClip = (plan: Case): readonly TrackRows[] => {
  const { places, times, turns } = motionOf(plan);
  const walk = new AnimationClip("walk", RATE.unset, [
    new QuaternionKeyframeTrack("from1.quaternion", times, turns),
    new VectorKeyframeTrack("from0.position", times, places),
  ]);
  const source = upstreamRig(sourcePlan(plan), "from");
  return upstreamRetargetClip(upstreamRig(plan, "to"), source, walk, {
    ...SHARED,
    fps: RATE.fps,
    useFirstFramePosition: plan.isKept,
  }).tracks;
};

const rowsOf = (tracks: readonly TrackRows[]): readonly number[] =>
  EffArray.flatMap(({ times, values }: TrackRows) => [...times, ...values])(tracks);

const namesOf = (tracks: readonly TrackRows[]): string =>
  EffArray.join(EffArray.map(({ name }: TrackRows) => name)(tracks), " ");

const sameClip = (plan: Case): boolean => {
  const own = ownClip(plan);
  const upstream = upstreamClip(plan);
  return namesOf(own) === namesOf(upstream) && isClose(rowsOf(own), rowsOf(upstream));
};

const compare = (plan: Case): Readonly<Record<string, boolean>> => ({
  clip: sameClip(plan),
  pose: samePose(ownRetargeted(plan), upstreamRetargeted(plan)),
  reach: samePose(ownSolved(plan), upstreamSolved(plan)),
});

oracleProperty({
  id: "effect-three.runtime.limbs-like-three",
  owns: [
    "src/animation/limbs/ik-solver.ts#createIkSolver",
    "src/animation/limbs/retarget-clip.ts#retargetClip",
    "src/animation/limbs/retarget.ts#retargetPose",
  ],
  law: {
    statement:
      "Limb solving and motion transfer leave every bone and every track where three leaves them.",
    authority: "three@0.188.0 CCDIKSolver and SkeletonUtils",
    limits: "Chains of four bones with positive scales; trimming is not compared.",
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
        Option.fromUndefinedOr(differs(checkpoint, "bones", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
