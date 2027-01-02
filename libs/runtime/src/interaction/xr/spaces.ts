import { createVec3, vec3Distance } from "@effect-three/math/math";
import { createGroup } from "@effect-three/spatial/scene";
import { Option, Predicate } from "effect";

import type {
  DevicePose,
  GripSpace,
  HandJoint,
  HandSpace,
  JointPose,
  JointSpace,
  SpaceGroup,
  TrackedSpace,
} from "./contract.ts";

const hiddenGroup = (): SpaceGroup => {
  const group = createGroup();
  group.matrixAutoUpdate = false;
  group.visible = false;
  return group;
};

export const createTrackedSpace = (): TrackedSpace =>
  Object.assign(hiddenGroup(), {
    hasLinearVelocity: false,
    linearVelocity: createVec3(),
    hasAngularVelocity: false,
    angularVelocity: createVec3(),
  });

export const createGripSpace = (): GripSpace =>
  Object.assign(createTrackedSpace(), { eventsEnabled: false });

export const createHandSpace = (): HandSpace =>
  Object.assign(hiddenGroup(), { joints: {}, inputState: { pinching: false } });

export const handJoint = (hand: HandSpace, { jointName }: HandJoint): JointSpace => {
  const known = hand.joints[jointName];
  if (Predicate.isNotUndefined(known)) {
    return known;
  }
  const joint = Object.assign(hiddenGroup(), { jointRadius: Option.none<number>() });
  Object.assign(hand.joints, { [jointName]: joint });
  hand.add(joint);
  return joint;
};

const placeSpace = (space: SpaceGroup, { transform }: JointPose): void => {
  space.matrix.fromArray(transform.matrix);
  space.matrix.decompose(space.position, space.quaternion, space.scale);
  space.matrixWorldNeedsUpdate = true;
};

const readMotion = (
  target: TrackedSpace["linearVelocity"],
  motion: DevicePose["linearVelocity"],
): boolean => {
  if (Predicate.isNullish(motion)) {
    return false;
  }
  target.set(motion.x, motion.y, motion.z);
  return true;
};

export const trackSpace = (space: TrackedSpace, pose: DevicePose): void => {
  placeSpace(space, pose);
  Object.assign(space, {
    hasLinearVelocity: readMotion(space.linearVelocity, pose.linearVelocity),
    hasAngularVelocity: readMotion(space.angularVelocity, pose.angularVelocity),
  });
};

export const trackJoint = (joint: JointSpace, pose: Option.Option<JointPose>): void => {
  if (Option.isSome(pose)) {
    placeSpace(joint, pose.value);
    Object.assign(joint, { jointRadius: Option.fromUndefinedOr(pose.value.radius) });
  }
  joint.visible = Option.isSome(pose);
};

export const fingerGap = ({ joints }: HandSpace): Option.Option<number> =>
  Option.all([
    Option.fromUndefinedOr(joints["index-finger-tip"]),
    Option.fromUndefinedOr(joints["thumb-tip"]),
  ]).pipe(Option.map(([index, thumb]) => vec3Distance(index.position, thumb.position)));
