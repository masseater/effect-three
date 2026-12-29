import { vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  OrthographicCamera as ThreeOrtho,
  PerspectiveCamera as ThreePerspective,
  Vector3 as ThreeVec3,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "three";

import {
  cameraLookAt,
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
  perspectiveCamera,
} from "./index.ts";

/** @hime5 effect-three.test.mutable-cams.zero */
const ZERO = 0;

/** @hime5 effect-three.test.mutable-cams.one */
const ONE = 1;

/** @hime5 effect-three.test.mutable-cams.two */
const TWO = 2;

/** @hime5 effect-three.test.mutable-cams.five */
const FIVE = 5;

/** @hime5 effect-three.test.mutable-cams.ten */
const TEN = 10;

/** @hime5 effect-three.test.mutable-cams.fov-min */
const FOV_MIN = 25;

/** @hime5 effect-three.test.mutable-cams.fov-max */
const FOV_MAX = 90;

/** @hime5 effect-three.test.mutable-cams.aspect-min */
const ASPECT_MIN = 0.5;

/** @hime5 effect-three.test.mutable-cams.aspect-max */
const ASPECT_MAX = 2.5;

/** @hime5 effect-three.test.mutable-cams.full-w */
const FULL_W = 1280;

/** @hime5 effect-three.test.mutable-cams.full-h */
const FULL_H = 720;

/** @hime5 effect-three.test.mutable-cams.off-max */
const OFF_MAX = 400;

/** @hime5 effect-three.test.mutable-cams.tile-min */
const TILE_MIN = 200;

/** @hime5 effect-three.test.mutable-cams.tile-max */
const TILE_MAX = 600;

/** @hime5 effect-three.test.mutable-cams.near-val */
const NEAR_VAL = 0.5;

/** @hime5 effect-three.test.mutable-cams.far-val */
const FAR_VAL = 100;

/** @hime5 effect-three.test.mutable-cams.oblique-val */
const OBLIQUE_VAL = -1.25;

/** @hime5 effect-three.test.mutable-cams.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable-cams.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.mutable-cams.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.mutable-cams.authority */
const AUTHORITY = "three@0.188.0 PerspectiveCamera and OrthographicCamera setViewOffset";

/** @hime5 effect-three.test.mutable-cams.plan-arb */
const viewPlanArb = record({
  fov: double({ min: FOV_MIN, max: FOV_MAX, noNaN: true }),
  aspect: double({ min: ASPECT_MIN, max: ASPECT_MAX, noNaN: true }),
  offX: double({ min: ZERO, max: OFF_MAX, noNaN: true }),
  offY: double({ min: ZERO, max: OFF_MAX, noNaN: true }),
  tileW: double({ min: TILE_MIN, max: TILE_MAX, noNaN: true }),
  tileH: double({ min: TILE_MIN, max: TILE_MAX, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = ZERO;
  for (let idx = ZERO; idx < right.length; idx += ONE) {
    const gap = Math.abs((left[idx] ?? Number.NaN) - (right[idx] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const checkPerspectiveViewOffset = (
  plan: Readonly<{
    fov: number;
    aspect: number;
    offX: number;
    offY: number;
    tileW: number;
    tileH: number;
  }>,
): boolean => {
  const own = createPerspectiveCameraHandle({
    fov: plan.fov,
    aspect: plan.aspect,
    near: NEAR_VAL,
    far: FAR_VAL,
    depthMode: "webgpu-zero-to-one",
  }).setViewOffset({
    fullWidth: FULL_W,
    fullHeight: FULL_H,
    x: plan.offX,
    y: plan.offY,
    width: plan.tileW,
    height: plan.tileH,
  });
  const ref = new ThreePerspective(plan.fov, plan.aspect, NEAR_VAL, FAR_VAL);
  ref.coordinateSystem = WebGPUCoordinateSystem;
  ref.setViewOffset(FULL_W, FULL_H, plan.offX, plan.offY, plan.tileW, plan.tileH);
  const projOk =
    maxGap([...own.projectionMatrix.elements], [...ref.projectionMatrix.elements]) <= TOL &&
    maxGap([...own.projectionMatrixInverse.elements], [...ref.projectionMatrixInverse.elements]) <=
      TOL;
  own.clearViewOffset();
  ref.clearViewOffset();
  return (
    projOk && maxGap([...own.projectionMatrix.elements], [...ref.projectionMatrix.elements]) <= TOL
  );
};

const checkOrthoViewOffset = (
  plan: Readonly<{
    offX: number;
    offY: number;
    tileW: number;
    tileH: number;
  }>,
): boolean => {
  const own = createOrthographicCameraHandle({
    left: -TEN,
    right: TEN,
    top: FIVE,
    bottom: -FIVE,
    near: NEAR_VAL,
    far: FAR_VAL,
    depthMode: "webgl-neg-one-to-one",
  });
  own.setViewOffset({
    fullWidth: FULL_W,
    fullHeight: FULL_H,
    x: plan.offX,
    y: plan.offY,
    width: plan.tileW,
    height: plan.tileH,
  });
  const ref = new ThreeOrtho(-TEN, TEN, FIVE, -FIVE, NEAR_VAL, FAR_VAL);
  ref.coordinateSystem = WebGLCoordinateSystem;
  ref.setViewOffset(FULL_W, FULL_H, plan.offX, plan.offY, plan.tileW, plan.tileH);
  return maxGap([...own.projectionMatrix.elements], [...ref.projectionMatrix.elements]) <= TOL;
};

const checkImmutableCameraLookAt = (): boolean => {
  const refCam = new ThreePerspective();
  refCam.position.set(ZERO, ZERO, FIVE);
  refCam.lookAt(FIVE, ZERO, ZERO);
  const ownCam = cameraLookAt(
    perspectiveCamera({ position: vec3(ZERO, ZERO, FIVE) }),
    vec3(FIVE, ZERO, ZERO),
  );
  return Math.abs(ownCam.quaternion.y - refCam.quaternion.y) <= TOL;
};

const checkWritableProjectionAndLookAt = (): boolean => {
  const own = createPerspectiveCameraHandle({
    fov: FOV_MIN,
    aspect: TWO,
    near: NEAR_VAL,
    far: FAR_VAL,
    position: vec3(ZERO, ZERO, TEN),
  });
  own.lookAt(vec3(FIVE, ZERO, ZERO)).updateMatrixWorld(true);
  const ref = new ThreePerspective(FOV_MIN, TWO, NEAR_VAL, FAR_VAL);
  ref.position.set(ZERO, ZERO, TEN);
  ref.lookAt(FIVE, ZERO, ZERO);
  ref.updateMatrixWorld(true);
  const ownDir = own.getWorldDirection();
  const refDir = ref.getWorldDirection(new ThreeVec3());
  own.projectionMatrix.elements[TWO] = OBLIQUE_VAL;
  return (
    own.isCamera &&
    own.projectionMatrix.elements[TWO] === OBLIQUE_VAL &&
    maxGap([ownDir.x, ownDir.y, ownDir.zz], [refDir.x, refDir.y, refDir.z]) <= TOL &&
    checkImmutableCameraLookAt()
  );
};

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.spatial.mutable-cameras-view-offset",
  owns: [
    "src/cameras/mutable-perspective-camera.ts#createPerspectiveCameraHandle",
    "src/cameras/mutable-ortho-camera.ts#createOrthographicCameraHandle",
  ],
  law: {
    statement:
      "Mutable perspective and orthographic cameras match three@0.188.0 setViewOffset, clearViewOffset, lookAt, getWorldDirection, and support writable projectionMatrix.",
    authority: AUTHORITY,
    limits: "FOV in [25, 90], aspect in [0.5, 2.5], viewOffset within 1280x720.",
  },
  histories: {
    arbitrary: viewPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("perspViewOffset", checkPerspectiveViewOffset(plan));
    observe("orthoViewOffset", checkOrthoViewOffset(plan));
    observe("writableProjAndDir", checkWritableProjectionAndLookAt());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = ["perspViewOffset", "orthoViewOffset", "writableProjAndDir"];
    for (const key of keys) {
      const actual = readObs(observations, key);
      if (!Predicate.isBoolean(actual) || actual !== expected.ok) {
        return Option.getOrElse(
          Option.fromUndefinedOr(differs(key, key, actual, expected.ok)),
          () => pass,
        );
      }
    }
    return pass;
  },
});
