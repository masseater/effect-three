import {
  createMat4,
  createQuat,
  createVec3,
  vec3,
  vec3Add,
  vec3Mul,
  vec3Scale,
} from "@effect-three/math/math";
import { WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Bone } from "./ik-chain.ts";
import { boneNamed, DEFAULT_HIP, hasRoot, isHip, sourceNameOf } from "./rig.ts";
import type { RetargetOptions, Rig } from "./rig.ts";

type WorldMatrix = ReturnType<typeof createMat4>;

type Placement = NonNullable<RetargetOptions["localOffsets"]>[string];

type Parent = Readonly<ReturnType<Bone["getParent"]>>;

/** @hime5 effect-three.runtime.animation.limbs.transfer */
interface Transfer {
  readonly target: Rig;
  readonly source: Rig;
  readonly options: RetargetOptions;
}

const placeUnder = (bone: Bone, parent: Parent, world: WorldMatrix): void => {
  if (Option.isSome(parent)) {
    bone.matrix.copy(parent.value.matrixWorld).invert().multiply(world);
  } else {
    bone.matrix.copy(world);
  }
  bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
};

const strikeBindPose = ({ boneInverses = [], bones }: Rig): void => {
  for (const [bone, inverse] of EffArray.zip(bones, boneInverses)) {
    bone.matrixWorld.copy(inverse).invert();
  }
  for (const bone of bones) {
    const parent = bone.getParent().pipe(Option.filter(({ isBone }) => isBone));
    placeUnder(bone, parent, bone.matrixWorld);
  }
};

const clearRootPlace = ({ root }: Rig, isCleared: boolean): void => {
  if (Predicate.isUndefined(root) || !isCleared) {
    return;
  }
  root.updateMatrixWorld();
  root.matrixWorld.identity();
  for (const child of root.children) {
    child.updateMatrixWorld(true);
  }
};

const intoTarget = (
  { root }: Rig,
  { isTargetMatrixUsed = false }: RetargetOptions,
): WorldMatrix => {
  if (Predicate.isUndefined(root) || isTargetMatrixUsed) {
    return createMat4();
  }
  return root.matrixWorld.clone().invert();
};

const offsetOf = (
  { name }: Readonly<Pick<Bone, "name">>,
  target: Rig,
  { localOffsets = {} }: RetargetOptions,
): Option.Option<Placement> =>
  Option.fromUndefinedOr(localOffsets[name]).pipe(Option.filter(() => hasRoot(target)));

const copiedWorld = (bone: Bone, from: Bone, { options, target }: Transfer): WorldMatrix => {
  from.updateMatrixWorld();
  const position = createVec3();
  const turn = createQuat();
  intoTarget(target, options).multiply(from.matrixWorld).decompose(position, turn, createVec3());
  const world = createMat4().makeRotationFromQuaternion(turn);
  const offset = offsetOf(bone, target, options);
  if (Option.isSome(offset)) {
    world.multiply(offset.value);
  }
  return world.setPosition(position);
};

const hipPlace = (place: Vec3, options: RetargetOptions): Vec3 => {
  const { hipInfluence = vec3(WHOLE, WHOLE, WHOLE), hipPosition = vec3(), scale = WHOLE } = options;
  return vec3Scale(vec3Add(vec3Mul(place, hipInfluence), hipPosition), scale);
};

const worldOf = (bone: Bone, transfer: Transfer): WorldMatrix => {
  const { options, source } = transfer;
  const from = sourceNameOf(bone, options).pipe(
    Option.flatMap((name) => boneNamed(source.bones, name)),
  );
  const world = Option.match(from, {
    onNone: () => bone.matrixWorld.clone(),
    onSome: (found) => copiedWorld(bone, found, transfer),
  });
  if (isHip(bone, options)) {
    const place = createVec3().setFromMatrixPosition(world).toImmutable();
    world.setPosition(hipPlace(place, options));
  }
  return world;
};

const restorePlaces = (
  bones: readonly Bone[],
  places: readonly Vec3[],
  options: RetargetOptions,
): void => {
  const { hip = DEFAULT_HIP } = options;
  for (const [bone, place] of EffArray.zip(bones, places)) {
    const name = Option.getOrElse(sourceNameOf(bone, options), () => bone.name);
    if (name !== hip) {
      bone.position.copy(place);
    }
  }
};

const transferAll = (transfer: Transfer): void => {
  for (const bone of transfer.target.bones) {
    placeUnder(bone, bone.getParent(), worldOf(bone, transfer));
    bone.updateMatrixWorld();
  }
};

const refreshRoot = ({ root }: Rig, isRefreshed: boolean): void => {
  if (Predicate.isNotUndefined(root) && isRefreshed) {
    root.updateMatrixWorld(true);
  }
};

export const retargetPose = (target: Rig, source: Rig, options: RetargetOptions = {}): Rig => {
  const { isBoneMatrixKept = true, isBonePositionKept = true } = options;
  if (hasRoot(target)) {
    strikeBindPose(target);
  }
  const places = EffArray.map(({ position }: Bone) => position.toImmutable())(target.bones);
  clearRootPlace(target, isBoneMatrixKept);
  transferAll({ options, source, target });
  if (isBonePositionKept) {
    restorePlaces(target.bones, places, options);
  }
  refreshRoot(target, isBoneMatrixKept);
  return target;
};
