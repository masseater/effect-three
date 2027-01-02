import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  Matrix4 as ThreeMatrix4,
  PerspectiveCamera as ThreePerspective,
  Quaternion as ThreeQuat,
  Vector3 as ThreeVec3,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "three";
import type { CoordinateSystem } from "three";

import { perspectiveCamera } from "./index.ts";

/** @hime5 effect-three.test.cameras.column-y-row-y */
const COLUMN_Y_ROW_Y = 5;

/** @hime5 effect-three.test.cameras.step */
const STEP = 1;

/** @hime5 effect-three.test.cameras.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.cameras.deg-full */
const DEG_FULL = 360;

/** @hime5 effect-three.test.cameras.runs */
const RUNS = 100;

/** @hime5 effect-three.test.cameras.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

/** @hime5 effect-three.test.cameras.authority */
const AUTHORITY = "three@0.188.0 PerspectiveCamera";

/** @hime5 effect-three.test.cameras.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.cameras.fov-min */
const FOV_MIN = 20;

/** @hime5 effect-three.test.cameras.fov-max */
const FOV_MAX = 110;

/** @hime5 effect-three.test.cameras.aspect-min */
const ASPECT_MIN = 0.5;

/** @hime5 effect-three.test.cameras.aspect-max */
const ASPECT_MAX = 2.5;

/** @hime5 effect-three.test.cameras.near-min */
const NEAR_MIN = 0.05;

/** @hime5 effect-three.test.cameras.near-max */
const NEAR_MAX = 2;

/** @hime5 effect-three.test.cameras.far-min */
const FAR_MIN = 20;

/** @hime5 effect-three.test.cameras.far-max */
const FAR_MAX = 500;

/** @hime5 effect-three.test.cameras.plan-arb */
const planArb = record({
  fov: double({ min: FOV_MIN, max: FOV_MAX, noNaN: true }),
  aspect: double({ min: ASPECT_MIN, max: ASPECT_MAX, noNaN: true }),
  near: double({ min: NEAR_MIN, max: NEAR_MAX, noNaN: true }),
  far: double({ min: FAR_MIN, max: FAR_MAX, noNaN: true }),
});

const maxElementDelta = (left: readonly number[], right: readonly number[]): number => {
  let worst = 0;
  for (let index = 0; index < right.length; index += STEP) {
    const gap = Math.abs((left[index] ?? Number.NaN) - (right[index] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const buildThreeProjection = (
  plan: Readonly<{ fov: number; aspect: number; near: number; far: number }>,
  coordinateSystem: CoordinateSystem,
): readonly number[] => {
  const camera = new ThreePerspective(plan.fov, plan.aspect, plan.near, plan.far);
  camera.coordinateSystem = coordinateSystem;
  camera.updateProjectionMatrix();
  return camera.projectionMatrix.elements;
};

const runCameraParity = (
  plan: Readonly<{ fov: number; aspect: number; near: number; far: number }>,
): Readonly<{ topScale: number; worstDelta: number }> => {
  const threeGl = buildThreeProjection(plan, WebGLCoordinateSystem);
  const threeGpu = buildThreeProjection(plan, WebGPUCoordinateSystem);
  const dummy = new ThreeMatrix4().compose(
    new ThreeVec3(),
    new ThreeQuat(),
    new ThreeVec3(WHOLE, WHOLE, WHOLE),
  );
  const ownGl = perspectiveCamera({
    fovDegrees: plan.fov,
    aspect: plan.aspect,
    near: plan.near,
    far: plan.far,
    depthMode: "webgl-neg-one-to-one",
  });
  const ownGpu = perspectiveCamera({
    fovDegrees: plan.fov,
    aspect: plan.aspect,
    near: plan.near,
    far: plan.far,
    depthMode: "webgpu-zero-to-one",
  });
  const worstDelta = Math.max(
    maxElementDelta(ownGl.projectionMatrix, threeGl),
    maxElementDelta(ownGpu.projectionMatrix, threeGpu),
    maxElementDelta(ownGl.worldMatrix, dummy.elements),
  );
  return { topScale: ownGl.projectionMatrix[COLUMN_Y_ROW_Y], worstDelta };
};

const findObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.cameras.matches-three-perspective-projection",
  owns: ["src/cameras/cameras.ts#perspectiveCamera"],
  law: {
    statement:
      "PerspectiveCamera produces identical projection matrices to three@0.188.0 for both WebGL2 [-1,1] and WebGPU [0,1] depth modes.",
    authority: AUTHORITY,
    limits: "FOV in [20, 110], aspect in [0.5, 2.5], near in [0.05, 2], far in [20, 500].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    glTopScale: WHOLE / Math.tan((plan.fov * Math.PI) / DEG_FULL),
    withinTolerance: true,
  }),
  driver: (plan, observe) => {
    const result = runCameraParity(plan);
    observe("glTopScale", result.topScale);
    observe("withinTolerance", result.worstDelta <= TOLERANCE);
  },
  check: (_plan, observations, expected) => {
    const topActual = findObs(observations, "glTopScale");
    if (!Predicate.isNumber(topActual) || Math.abs(topActual - expected.glTopScale) > TOLERANCE) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("glTopScale", "GL projection Y scale", topActual, expected.glTopScale),
        ),
        () => pass,
      );
    }
    const tolActual = findObs(observations, "withinTolerance");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs(
          "withinTolerance",
          "three@0.188.0 camera matrix parity",
          tolActual,
          expected.withinTolerance,
        ),
      ),
      () => pass,
    );
  },
});
