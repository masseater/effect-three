import { Option, Predicate } from "effect";

import type {
  DeviceFrame,
  DevicePose,
  GripSpace,
  HandSpace,
  InputSource,
  SpaceGroup,
  TrackedSpace,
} from "./contract.ts";
import {
  createGripSpace,
  createHandSpace,
  createTrackedSpace,
  fingerGap,
  handJoint,
  trackJoint,
  trackSpace,
} from "./spaces.ts";

type SpaceEvent = Parameters<SpaceGroup["dispatchEvent"]>[0];

/** @hime5 effect-three.runtime.xr.moment */
interface Moment {
  readonly source: InputSource;
  readonly frame: DeviceFrame;
  readonly reference: object;
}

/** @hime5 effect-three.runtime.xr.controller */
interface XrController {
  readonly getHandSpace: () => HandSpace;
  readonly getTargetRaySpace: () => TrackedSpace;
  readonly getGripSpace: () => GripSpace;
  readonly dispatchEvent: (event: SpaceEvent) => void;
  readonly connect: (source: InputSource) => void;
  readonly disconnect: (source: InputSource) => void;
  readonly update: (
    source: Option.Option<InputSource>,
    frame: DeviceFrame,
    reference: object,
  ) => void;
}

/** @hime5 effect-three.runtime.xr.pinch */
const PINCH = { begin: 0.015, end: 0.025 } as const;

const isWatching = ({ frame }: Moment): boolean =>
  frame.session.visibilityState !== "visible-blurred";

const show = (space: Option.Option<SpaceGroup>, visible: boolean): void => {
  if (Option.isSome(space)) {
    space.value.visible = visible;
  }
};

class XrControllerImpl implements XrController {
  #ray: Option.Option<TrackedSpace> = Option.none();
  #grip: Option.Option<GripSpace> = Option.none();
  #hand: Option.Option<HandSpace> = Option.none();

  public getHandSpace(): HandSpace {
    const hand = Option.getOrElse(this.#hand, createHandSpace);
    this.#hand = Option.some(hand);
    return hand;
  }

  public getTargetRaySpace(): TrackedSpace {
    const ray = Option.getOrElse(this.#ray, createTrackedSpace);
    this.#ray = Option.some(ray);
    return ray;
  }

  public getGripSpace(): GripSpace {
    const grip = Option.getOrElse(this.#grip, createGripSpace);
    this.#grip = Option.some(grip);
    return grip;
  }

  #spaces(): readonly SpaceGroup[] {
    const spaces: readonly Option.Option<SpaceGroup>[] = [this.#ray, this.#grip, this.#hand];
    const ready: SpaceGroup[] = [];
    for (const space of spaces) {
      if (Option.isSome(space)) {
        ready.push(space.value);
      }
    }
    return ready;
  }

  public dispatchEvent(event: SpaceEvent): void {
    for (const space of this.#spaces()) {
      space.dispatchEvent(event);
    }
  }

  public connect(source: InputSource): void {
    if (Option.isSome(this.#hand) && Predicate.isNotUndefined(source.hand)) {
      for (const joint of source.hand.values()) {
        handJoint(this.#hand.value, joint);
      }
    }
    this.dispatchEvent({ type: "connected", data: source });
  }

  public disconnect(source: InputSource): void {
    this.dispatchEvent({ type: "disconnected", data: source });
    for (const space of this.#spaces()) {
      space.visible = false;
    }
  }

  public update(given: Option.Option<InputSource>, frame: DeviceFrame, reference: object): void {
    const moment = given.pipe(
      Option.map((source): Moment => ({ source, frame, reference })),
      Option.filter(isWatching),
    );
    const hasHand = Option.exists(moment, (now) => this.#followHand(now));
    let held = Option.none<DevicePose>();
    if (Option.isSome(moment) && !hasHand) {
      held = this.#followGrip(moment.value);
    }
    const isAimed = Option.exists(moment, (now) => this.#followRay(now, held));
    show(this.#ray, isAimed);
    show(this.#grip, Option.isSome(held));
    show(this.#hand, hasHand);
  }

  #followHand({ source, frame, reference }: Moment): boolean {
    if (Option.isNone(this.#hand) || Predicate.isUndefined(source.hand)) {
      return false;
    }
    const hand = this.#hand.value;
    for (const joint of source.hand.values()) {
      const pose = Option.fromNullishOr(frame.getJointPose(joint, reference));
      trackJoint(handJoint(hand, joint), pose);
    }
    this.#watchPinch(hand, source);
    return true;
  }

  #watchPinch(hand: HandSpace, { handedness }: InputSource): void {
    const gap = fingerGap(hand);
    if (Option.isNone(gap)) {
      return;
    }
    const { inputState } = hand;
    if (inputState.pinching && gap.value > PINCH.end) {
      Object.assign(inputState, { pinching: false });
      this.dispatchEvent({ type: "pinchend", handedness });
    } else if (!inputState.pinching && gap.value <= PINCH.begin) {
      Object.assign(inputState, { pinching: true });
      this.dispatchEvent({ type: "pinchstart", handedness });
    }
  }

  #followGrip({ source, frame, reference }: Moment): Option.Option<DevicePose> {
    if (Option.isNone(this.#grip) || Predicate.isUndefined(source.gripSpace)) {
      return Option.none();
    }
    const grip = this.#grip.value;
    const pose = Option.fromNullishOr(frame.getPose(source.gripSpace, reference));
    if (Option.isSome(pose)) {
      trackSpace(grip, pose.value);
      if (grip.eventsEnabled) {
        grip.dispatchEvent({ type: "gripUpdated", data: source });
      }
    }
    return pose;
  }

  #followRay({ source, frame, reference }: Moment, held: Option.Option<DevicePose>): boolean {
    if (Option.isNone(this.#ray)) {
      return false;
    }
    const aimed = Option.fromNullishOr(frame.getPose(source.targetRaySpace, reference));
    const pose = Option.orElse(aimed, () => held);
    if (Option.isSome(pose)) {
      trackSpace(this.#ray.value, pose.value);
      this.dispatchEvent({ type: "move" });
    }
    return Option.isSome(pose);
  }
}

export const createXrController = (): XrController => new XrControllerImpl();
