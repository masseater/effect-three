import {
  clamp,
  createQuat,
  createVec3,
  euclideanModulo,
  quatFromAxisAngle,
  vec3,
  vec3ApplyQuat,
  vec3Cross,
  vec3Dot,
  vec3Max,
  vec3Min,
  vec3Normalize,
  vec3Sub,
} from "@effect-three/math/math";
import { FLIPPED, MIDPOINT, NOTHING, STEP, TWO_PI, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Bone, IkChain, IkLink } from "./ik-chain.ts";

/** @hime5 effect-three.runtime.animation.limbs.settled-angle */
const SETTLED_ANGLE = 1e-5;

/** @hime5 effect-three.runtime.animation.limbs.solver */
export interface IkSolver {
  readonly bones: readonly Bone[];
  readonly chains: readonly IkChain[];
  readonly update: (blend?: number) => IkSolver;
  readonly updateChain: (chain: IkChain, blend?: number) => IkSolver;
}

/** @hime5 effect-three.runtime.animation.limbs.reach */
interface Reach {
  readonly effector: Bone;
  readonly goal: Vec3;
  readonly chain: IkChain;
}

const placeOf = ({ matrixWorld }: Readonly<Pick<Bone, "matrixWorld">>): Vec3 =>
  createVec3().setFromMatrixPosition(matrixWorld).toImmutable();

const wrapAround = (center: number, angle: number): number =>
  center + euclideanModulo(angle - center + Math.PI, TWO_PI) - Math.PI;

const wrapBetween = (angles: Vec3, { rotationMax, rotationMin }: IkLink): Vec3 => {
  if (Predicate.isUndefined(rotationMin) || Predicate.isUndefined(rotationMax)) {
    return angles;
  }
  return vec3(
    wrapAround((rotationMin.x + rotationMax.x) * MIDPOINT, angles.x),
    wrapAround((rotationMin.y + rotationMax.y) * MIDPOINT, angles.y),
    wrapAround((rotationMin.zz + rotationMax.zz) * MIDPOINT, angles.zz),
  );
};

const limitAngles = (bone: Bone, link: IkLink): void => {
  const { rotationMax, rotationMin } = link;
  if (Predicate.isUndefined(rotationMin) && Predicate.isUndefined(rotationMax)) {
    return;
  }
  const { order, x, y, zz } = bone.rotation;
  const wrapped = wrapBetween(vec3(x, y, zz), link);
  const raised = vec3Max(wrapped, rotationMin ?? wrapped);
  const angles = vec3Min(raised, rotationMax ?? raised);
  bone.rotation.set(angles.x, angles.y, { zz: angles.zz, order });
};

const limitAxis = (bone: Bone, { limitation }: IkLink): void => {
  if (Predicate.isUndefined(limitation)) {
    return;
  }
  const { x, y, zz } = bone.quaternion;
  const cosine = Math.min(bone.quaternion.ww, WHOLE);
  const side = WHOLE - (WHOLE - FLIPPED) * Number(vec3Dot(vec3(x, y, zz), limitation) < NOTHING);
  const sine = side * Math.sqrt(WHOLE - cosine * cosine);
  bone.quaternion.set(limitation.x * sine, limitation.y * sine, {
    zz: limitation.zz * sine,
    ww: cosine,
  });
};

type Turn = ReturnType<typeof quatFromAxisAngle>;

const aimFrom = ({ matrixWorld }: Readonly<Pick<Bone, "matrixWorld">>): ((point: Vec3) => Vec3) => {
  const pivot = createVec3();
  const turn = createQuat();
  matrixWorld.decompose(pivot, turn, createVec3());
  const intoBone = turn.invert();
  return (point) => {
    const arm = vec3Sub(point, pivot);
    return vec3Normalize(vec3ApplyQuat(arm, intoBone));
  };
};

const bendFor = (bone: Bone, { chain, effector, goal }: Reach): Option.Option<Turn> => {
  const aim = aimFrom(bone);
  const current = aim(placeOf(effector));
  const wanted = aim(goal);
  const angle = Math.acos(clamp(vec3Dot(wanted, current), FLIPPED, WHOLE));
  if (angle < SETTLED_ANGLE) {
    return Option.none();
  }
  const { maxAngle = Number.POSITIVE_INFINITY, minAngle = NOTHING } = chain;
  const axis = vec3Normalize(vec3Cross(current, wanted));
  return Option.some(quatFromAxisAngle(axis, clamp(angle, minAngle, maxAngle)));
};

const bendLink = (bone: Bone, link: IkLink, reach: Reach): boolean => {
  const bend = bendFor(bone, reach);
  if (Option.isNone(bend)) {
    return false;
  }
  bone.quaternion.multiply(bend.value);
  limitAxis(bone, link);
  limitAngles(bone, link);
  bone.updateMatrixWorld(true);
  return true;
};

/** @hime5 effect-three.runtime.animation.limbs.joint */
interface Joint {
  readonly bone: Bone;
  readonly link: IkLink;
}

const bendAll = (joints: readonly Joint[], reach: Reach): boolean => {
  let isBent = false;
  for (const { bone, link } of joints) {
    isBent = bendLink(bone, link, reach) || isBent;
  }
  return isBent;
};

const jointsOf = (bones: readonly Bone[], links: readonly IkLink[]): readonly Joint[] =>
  EffArray.getSomes(
    EffArray.map((link: IkLink) =>
      Option.map(EffArray.get(bones, link.index), (bone) => ({ bone, link })),
    )(links),
  );

const settle = (joints: readonly Joint[], reach: Reach): number => {
  const active = pipe(
    joints,
    EffArray.takeWhile(({ link }) => link.isEnabled ?? true),
  );
  const { iterations = WHOLE } = reach.chain;
  let round = 0;
  while (round < iterations && bendAll(active, reach)) {
    round += STEP;
  }
  return round;
};

const reachWith = (joints: readonly Joint[], reach: Reach, blend: number): void => {
  const initial = EffArray.map(({ bone }: Joint) => bone.quaternion.clone())(joints);
  settle(joints, reach);
  if (blend >= WHOLE) {
    return;
  }
  for (const [{ bone }, turn] of EffArray.zip(joints, initial)) {
    bone.quaternion.copy(turn.slerp(bone.quaternion, blend));
    bone.updateMatrixWorld(true);
  }
};

class IkSolverImpl implements IkSolver {
  public readonly bones: readonly Bone[];
  public readonly chains: readonly IkChain[];

  public constructor(bones: readonly Bone[], chains: readonly IkChain[]) {
    this.bones = bones;
    this.chains = chains;
  }

  public updateChain(chain: IkChain, blend = WHOLE): this {
    const ends = Option.all({
      effector: EffArray.get(this.bones, chain.effector),
      target: EffArray.get(this.bones, chain.target),
    });
    if (Option.isSome(ends)) {
      const { effector, target } = ends.value;
      const reach = { chain, effector, goal: placeOf(target) };
      reachWith(jointsOf(this.bones, chain.links), reach, chain.blend ?? blend);
    }
    return this;
  }

  public update(blend = WHOLE): this {
    for (const chain of this.chains) {
      this.updateChain(chain, blend);
    }
    return this;
  }
}

export const createIkSolver = (bones: readonly Bone[], chains: readonly IkChain[]): IkSolver =>
  new IkSolverImpl(bones, chains);
