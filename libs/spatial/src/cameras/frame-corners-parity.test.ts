import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { integer, record } from "fast-check";
import { PerspectiveCamera, Vector3 } from "three";
import { frameCorners as upstreamFrame } from "three/addons/utils/CameraUtils.js";

import type { Vec3 } from "#/types.ts";

import { createPerspectiveCameraHandle, frameCorners, framedFov } from "./index.ts";

/** @hime5 effect-three.test.frame-corners-parity.plan */
const PLAN = {
  tolerance: 2e-4,
  runs: 80,
  step: 3.7,
  near: 0.5,
  far: 40,
  fov: 50,
  aspect: 1.3,
  distance: 11.3,
} as const;

/** @hime5 effect-three.test.frame-corners-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.frame-corners-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.frame-corners-parity.offset */
const offsetArb = integer({ min: -9, max: 9 });

/** @hime5 effect-three.test.frame-corners-parity.extent */
const extentArb = integer({ min: 1, max: 9 });

/** @hime5 effect-three.test.frame-corners-parity.case */
const caseArb = record({
  across: offsetArb,
  down: offsetArb,
  depth: offsetArb,
  width: extentArb,
  height: extentArb,
  lean: offsetArb,
});

/** @hime5 effect-three.test.frame-corners-parity.plan-shape */
interface WindowCase {
  readonly across: number;
  readonly down: number;
  readonly depth: number;
  readonly width: number;
  readonly height: number;
  readonly lean: number;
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

const pointOf = ({ x, y, zz }: Vec3): Vector3 => new Vector3(x, y, zz);

const compare = (plan: WindowCase): Readonly<Record<string, boolean>> => {
  const { aspect, distance, far, fov, near, step } = PLAN;
  const bottomLeft = { x: plan.across / step, y: plan.down / step, zz: plan.depth / step };
  const bottomRight = { ...bottomLeft, x: bottomLeft.x + plan.width };
  const topLeft = { ...bottomLeft, y: bottomLeft.y + plan.height, zz: plan.lean / step };
  const own = frameCorners(
    createPerspectiveCameraHandle({
      fov,
      aspect,
      near,
      far,
      position: { x: 0, y: 0, zz: distance },
      depthMode: "webgl-neg-one-to-one",
    }),
    { bottomLeft, bottomRight, topLeft },
  );
  const upstream = new PerspectiveCamera(fov, aspect, near, far);
  upstream.position.setZ(distance);
  upstreamFrame(upstream, pointOf(bottomLeft), pointOf(bottomRight), pointOf(topLeft), true);
  return {
    turn: isClose(own.quaternion.toArray(), upstream.quaternion.toArray()),
    projection: isClose([...own.projectionMatrix.elements], upstream.projectionMatrix.elements),
    fov: isClose([framedFov(own, { bottomLeft, bottomRight, topLeft })], [upstream.fov]),
  };
};

oracleProperty({
  id: "effect-three.cameras.frame-corners-match-three",
  owns: ["src/cameras/frame-corners.ts#frameCorners", "src/cameras/frame-corners.ts#framedFov"],
  law: {
    statement:
      "Framing a window with a camera gives the turn, projection and field of view of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/utils/CameraUtils.js",
    limits: "Windows leaning about the horizontal axis in front of the eye.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three framed camera", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
