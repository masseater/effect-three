import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { array, boolean, constantFrom, double, integer, record } from "fast-check";
import { Matrix4, Quaternion, Vector3 } from "three";
import { vi } from "vite-plus/test";

import type { DeviceFrame, DevicePose, InputSource, JointPose } from "./contract.ts";
import { createXrController } from "./index.ts";

/** @hime5 effect-three.test.xr.plan */
const PLAN = {
  runs: 200,
  steps: 12,
  reach: 3,
  closest: 0,
  widest: 40,
  millimetres: 1000,
  digits: 4,
} as const;

const FIXED_SEEDS: readonly number[] = [PLAN.steps];

/** @hime5 effect-three.test.xr.spaces */
const SPACES = { ray: { role: "ray" }, grip: { role: "grip" } } as const;

/** @hime5 effect-three.test.xr.index-tip */
const INDEX_TIP = "index-finger-tip";

/** @hime5 effect-three.test.xr.joints */
const JOINTS = [{ jointName: INDEX_TIP }, { jointName: "thumb-tip" }] as const;

/** @hime5 effect-three.test.xr.place */
const PLACE = double({ min: -PLAN.reach, max: PLAN.reach, noNaN: true });

/** @hime5 effect-three.test.xr.steps */
const STEPS = array(
  record({
    act: constantFrom("update", "update", "update", "connect", "disconnect", "lose"),
    x: PLACE,
    turn: PLACE,
    gap: integer({ min: PLAN.closest, max: PLAN.widest }),
    hasHand: boolean(),
    hasGrip: boolean(),
    isAimed: boolean(),
    isHeld: boolean(),
    isMoving: boolean(),
    isBlurred: boolean(),
  }),
  { minLength: 1, maxLength: PLAN.steps },
);

type Step = Parameters<Parameters<typeof STEPS.map>[0]>[0][number];

type Own = ReturnType<typeof createXrController>;

/** @hime5 effect-three.test.xr.readable-space */
interface ReadableSpace {
  readonly visible: boolean;
  readonly matrix: Readonly<{ elements: Iterable<number> }>;
  readonly position: Readonly<{ x: number; y: number }>;
}

/** @hime5 effect-three.test.xr.any-controller */
interface Controller extends Omit<Own, "getHandSpace" | "update"> {
  readonly getHandSpace: () => ReadableSpace &
    Readonly<{
      joints: Readonly<Record<string, ReadableSpace>>;
      inputState: Readonly<{ pinching: boolean }>;
    }>;
}

/** @hime5 effect-three.test.xr.upstream */
const UPSTREAM = await vi.importActual<{
  readonly WebXRController: new () => Controller & {
    readonly update: (source: InputSource | null, frame: DeviceFrame, space: object) => unknown;
  };
}>("three");

type PoseAnswer = ReturnType<DeviceFrame["getPose"]>;

/** @hime5 effect-three.test.xr.lost-pose */
const LOST = Option.getOrNull(Option.none());

/** @hime5 effect-three.test.xr.axis-parts */
const AXIS = { off: 0, on: 1 } as const;

/** @hime5 effect-three.test.xr.turn-axis */
const TURN_AXIS = new Vector3(AXIS.off, AXIS.on, AXIS.off);

/** @hime5 effect-three.test.xr.full-size */
const FULL_SIZE = new Vector3(AXIS.on, AXIS.on, AXIS.on);

const matrixAt = (x: number, turn: number): Float32Array =>
  new Float32Array(
    new Matrix4().compose(
      new Vector3(x, turn, PLAN.reach),
      new Quaternion().setFromAxisAngle(TURN_AXIS, turn),
      FULL_SIZE,
    ).elements,
  );

const poseAt = ({ x, turn, isMoving }: Step, shift: number): DevicePose => {
  const transform = { matrix: matrixAt(x + shift, turn) };
  if (!isMoving) {
    return { transform };
  }
  return {
    transform,
    linearVelocity: new Vector3(x, turn, shift),
    angularVelocity: new Vector3(turn, shift, x),
  };
};

const sourceOf = ({ hasHand, hasGrip }: Step): InputSource => {
  const source = { handedness: "left", targetRaySpace: SPACES.ray };
  const held = { ...source, gripSpace: SPACES.grip };
  if (hasHand) {
    return { ...held, hand: new Map(JOINTS.entries()) };
  }
  if (hasGrip) {
    return held;
  }
  return source;
};

const isFound = ({ isAimed, isHeld }: Step, space: object): boolean => {
  if (space === SPACES.ray) {
    return isAimed;
  }
  return isHeld;
};

const reachOf = ({ gap }: Step): number => gap / PLAN.millimetres;

const frameOf = (step: Step): DeviceFrame => {
  let visibilityState = "visible";
  if (step.isBlurred) {
    visibilityState = "visible-blurred";
  }
  return {
    session: { visibilityState },
    getPose: (space): PoseAnswer => {
      if (isFound(step, space)) {
        return poseAt(step, PLAN.reach);
      }
      return LOST;
    },
    getJointPose: ({ jointName }): JointPose => {
      if (jointName === INDEX_TIP) {
        return { ...poseAt(step, PLAN.closest), radius: reachOf(step) };
      }
      return { ...poseAt(step, reachOf(step)), radius: reachOf(step) };
    },
  };
};

/** @hime5 effect-three.test.xr.heard */
interface Heard {
  readonly add: (type: string) => void;
  readonly list: () => readonly string[];
}

const makeHeard = (): Heard => {
  const types: string[] = [];
  return {
    add: (type): void => {
      types.push(type);
    },
    list: (): readonly string[] => types,
  };
};

/** @hime5 effect-three.test.xr.subject */
interface Subject {
  readonly controller: Controller;
  readonly follow: (source: Option.Option<InputSource>, frame: DeviceFrame) => unknown;
  readonly heard: Heard;
}

const listen = ({ controller, heard }: Subject): void => {
  for (const type of ["connected", "disconnected", "move", "pinchstart", "pinchend"]) {
    controller.getTargetRaySpace().addEventListener(type, (event: Readonly<{ type: string }>) => {
      heard.add(event.type);
    });
  }
  controller.getGripSpace().eventsEnabled = true;
  controller.getGripSpace().addEventListener("gripUpdated", () => {
    heard.add("grip");
  });
  controller.getHandSpace();
};

const readSpace = (space: ReadableSpace): readonly unknown[] => [
  space.visible,
  ...EffArray.map((element: number) => element.toFixed(PLAN.digits))([...space.matrix.elements]),
  space.position.x.toFixed(PLAN.digits),
  space.position.y.toFixed(PLAN.digits),
];

/** @hime5 effect-three.runtime.xr.parity.moving-space */
type MovingSpace = Omit<ReturnType<Own["getTargetRaySpace"]>, keyof ReadableSpace> & ReadableSpace;

const readMotion = (space: Readonly<MovingSpace>): readonly unknown[] => [
  ...readSpace(space),
  space.hasLinearVelocity,
  space.linearVelocity.x,
  space.linearVelocity.y,
  space.hasAngularVelocity,
  space.angularVelocity.x,
  space.angularVelocity.y,
];

const readSubject = ({ controller, heard }: Subject): string => {
  const hand = controller.getHandSpace();
  const joints = EffArray.map(readSpace)(EffRecord.values(hand.joints));
  return String([
    ...readMotion(controller.getTargetRaySpace()),
    ...readMotion(controller.getGripSpace()),
    ...readSpace(hand),
    hand.inputState.pinching,
    ...joints,
    ...heard.list(),
  ]);
};

const takeStep = ({ controller, follow }: Subject, step: Step): void => {
  const source = sourceOf(step);
  if (step.act === "connect") {
    controller.connect(source);
  } else if (step.act === "disconnect") {
    controller.disconnect(source);
  } else if (step.act === "lose") {
    follow(Option.none(), frameOf(step));
  } else {
    follow(Option.some(source), frameOf(step));
  }
};

const ownSubject = (): Subject => {
  const controller = createXrController();
  return {
    controller,
    follow: (source, frame): void => {
      controller.update(source, frame, SPACES);
    },
    heard: makeHeard(),
  };
};

const upstreamSubject = (): Subject => {
  const controller = new UPSTREAM.WebXRController();
  return {
    controller,
    follow: (source, frame): unknown => controller.update(Option.getOrNull(source), frame, SPACES),
    heard: makeHeard(),
  };
};

oracleProperty({
  id: "effect-three.interaction.xr-controller-follows-its-device-like-three",
  owns: ["src/interaction/xr/controller.ts#createXrController"],
  law: {
    statement: "Rays, grips, hands and pinches follow the input source as they do in three.",
    authority: "three@0.188.0 WebXRController",
    limits: "Two finger joints, poses within three units and up to twelve frames.",
  },
  histories: { arbitrary: STEPS, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (steps, observe) => {
    const own = ownSubject();
    const upstream = upstreamSubject();
    listen(own);
    listen(upstream);
    for (const [index, step] of steps.entries()) {
      takeStep(own, step);
      takeStep(upstream, step);
      observe(`${String(index)} ${step.act}`, readSubject(own) === readSubject(upstream));
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three controller state", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
