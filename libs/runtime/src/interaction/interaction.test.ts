import { mat4Compose, quatIdentity, vec3 } from "@effect-three/math/math";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  Box3 as ThreeBox3,
  Matrix4,
  PerspectiveCamera,
  Ray as ThreeRay,
  Raycaster,
  Sphere as ThreeSphere,
  Vector2,
  Vector3,
} from "three";

import {
  buildGeometryBvh,
  createRay,
  ndcFromPointer,
  rayFromCamera,
  rayIntersectBox3,
  rayIntersectPlane,
  rayIntersectSphere,
  rayIntersectTriangle,
  raycastBvh,
  raycastGeometry,
  raycastLine,
  raycastMesh,
} from "./index.ts";

/** @hime5 effect-three.test.interaction.zero */
const ZERO = 0;

/** @hime5 effect-three.test.interaction.one */
const ONE = 1;

/** @hime5 effect-three.test.interaction.two */
const TWO = 2;

/** @hime5 effect-three.test.interaction.five */
const FIVE = 5;

/** @hime5 effect-three.test.interaction.runs */
const RUNS = 100;

/** @hime5 effect-three.test.interaction.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.interaction.half-scale */
const HALF_SCALE = 0.5;

/** @hime5 effect-three.test.interaction.fov */
const TEST_FOV = 60;

/** @hime5 effect-three.test.interaction.far */
const TEST_FAR = 100;

/** @hime5 effect-three.test.interaction.viewport */
const VIEWPORT = { left: ZERO, top: ZERO, width: 100, height: 100 };

/** @hime5 effect-three.test.interaction.offset-max */
const MAX_OFFSET = 0.8;

/** @hime5 effect-three.test.interaction.authority */
const AUTHORITY =
  "Ray intersections, PerspectiveCamera unprojection, off-midpoint line hits, and non-uniform-scale normals match three@0.188.0.";

/** @hime5 effect-three.test.interaction.plan */
interface RayPlan {
  readonly ox: number;
  readonly oy: number;
  readonly radius: number;
}

/** @hime5 effect-three.test.interaction.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.interaction.plan-arb */
const rayPlanArb = record({
  ox: double({ min: -MAX_OFFSET, max: MAX_OFFSET, noNaN: true }),
  oy: double({ min: -MAX_OFFSET, max: MAX_OFFSET, noNaN: true }),
  radius: double({ min: ONE, max: TWO, noNaN: true }),
});

const checkRayParity = (plan: RayPlan): boolean => {
  const ray = createRay({ x: plan.ox, y: plan.oy, zz: FIVE }, { x: ZERO, y: ZERO, zz: -ONE });
  const threeRay = new ThreeRay(new Vector3(plan.ox, plan.oy, FIVE), new Vector3(ZERO, ZERO, -ONE));
  const sphereHit = rayIntersectSphere(ray, {
    center: { x: ZERO, y: ZERO, zz: ZERO },
    radius: plan.radius,
  });
  const threeSpherePt = threeRay.intersectSphere(
    new ThreeSphere(new Vector3(), plan.radius),
    new Vector3(),
  );
  const boxHit = rayIntersectBox3(ray, {
    min: { x: -ONE, y: -ONE, zz: -ONE },
    max: { x: ONE, y: ONE, zz: ONE },
  });
  const threeBoxPt = threeRay.intersectBox(
    new ThreeBox3(new Vector3(-ONE, -ONE, -ONE), new Vector3(ONE, ONE, ONE)),
    new Vector3(),
  );
  const sphereOk =
    (Option.isNone(sphereHit) && Predicate.isNull(threeSpherePt)) ||
    (Option.isSome(sphereHit) &&
      Predicate.isNotNull(threeSpherePt) &&
      Math.abs(sphereHit.value - threeRay.origin.distanceTo(threeSpherePt)) <= TOL);
  const boxOk =
    Option.isSome(boxHit) &&
    Predicate.isNotNull(threeBoxPt) &&
    Math.abs(boxHit.value - threeRay.origin.distanceTo(threeBoxPt)) <= TOL;
  return sphereOk && boxOk;
};

const checkCameraRayParity = (plan: RayPlan): boolean => {
  const cam = new PerspectiveCamera(TEST_FOV, ONE + HALF_SCALE, HALF_SCALE, TEST_FAR);
  cam.position.set(ZERO, TWO, FIVE);
  cam.lookAt(ZERO, ZERO, ZERO);
  cam.updateMatrixWorld();
  const invViewProj = new Matrix4()
    .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    .invert().elements;
  const rc = new Raycaster();
  rc.setFromCamera(new Vector2(plan.ox * HALF_SCALE, plan.oy * HALF_SCALE), cam);
  const ray = rayFromCamera(
    vec3(ZERO, TWO, FIVE),
    { x: plan.ox * HALF_SCALE, y: plan.oy * HALF_SCALE },
    invViewProj,
  );
  return (
    Math.abs(ray.direction.x - rc.ray.direction.x) <= TOL &&
    Math.abs(ray.direction.y - rc.ray.direction.y) <= TOL &&
    Math.abs(ray.direction.zz - rc.ray.direction.z) <= TOL
  );
};

const checkParallelRayLine = (): boolean => {
  const seg = new Float32Array([ZERO, ZERO, ZERO, FIVE + FIVE, ZERO, ZERO]);
  const hit = raycastLine(
    seg,
    createRay(
      vec3(FIVE + FIVE + HALF_SCALE * HALF_SCALE, HALF_SCALE * HALF_SCALE, ZERO),
      vec3(ONE, ZERO, ZERO),
    ),
    HALF_SCALE,
  );
  return hit.length === ONE;
};

const checkCameraLineAndNormal = (plan: RayPlan): boolean => {
  const lineHits = raycastLine(
    new Float32Array([-FIVE, ZERO, ZERO, FIVE, ZERO, ZERO]),
    createRay(vec3(FIVE - ONE, ZERO, FIVE), vec3(ZERO, ZERO, -ONE)),
    HALF_SCALE,
  );
  const scaled = mat4Compose(vec3(), quatIdentity(), vec3(ONE, TWO, HALF_SCALE));
  const meshHit = raycastMesh(boxGeometry({ width: TWO, height: TWO, depth: TWO }), scaled, {
    ray: createRay(vec3(ZERO, ZERO, FIVE), vec3(ZERO, ZERO, -ONE)),
  })[ZERO];
  const coplanar = rayIntersectPlane(createRay(vec3(), vec3(ONE, ZERO, ZERO)), {
    normal: vec3(ZERO, ONE, ZERO),
    constant: ZERO,
  });
  return (
    checkCameraRayParity(plan) &&
    checkParallelRayLine() &&
    lineHits.length === ONE &&
    Predicate.isNotUndefined(meshHit) &&
    Math.abs(meshHit.normal.zz - ONE) <= TOL &&
    Option.isSome(coplanar) &&
    coplanar.value === ZERO
  );
};

const checkGeometryAndBvh = (plan: RayPlan): boolean => {
  const box = boxGeometry({ width: TWO, height: TWO, depth: TWO });
  const bvh = buildGeometryBvh(box);
  const ray = createRay(
    { x: plan.ox * HALF_SCALE, y: plan.oy * HALF_SCALE, zz: FIVE },
    { x: ZERO, y: ZERO, zz: -ONE },
  );
  const brute = raycastGeometry(box, ray);
  const accel = raycastBvh(box, bvh, { ray });
  const firstBrute = brute[ZERO];
  const firstAccel = accel[ZERO];
  const triHit = rayIntersectTriangle(ray, [
    { x: -TWO, y: -TWO, zz: ZERO },
    { x: TWO, y: -TWO, zz: ZERO },
    { x: ZERO, y: TWO, zz: ZERO },
  ]);
  const ndc = ndcFromPointer(VIEWPORT.width / TWO, VIEWPORT.height / TWO, VIEWPORT);
  return (
    Predicate.isNotUndefined(firstBrute) &&
    Predicate.isNotUndefined(firstAccel) &&
    brute.length === accel.length &&
    Math.abs(firstBrute.distance - firstAccel.distance) <= TOL &&
    Option.isSome(triHit) &&
    Math.abs(ndc.x) <= TOL &&
    Math.abs(ndc.y) <= TOL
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
  id: "effect-three.interaction.ray-and-bvh-match-three",
  owns: ["src/interaction/ray.ts#rayIntersectSphere", "src/interaction/raycast.ts#raycastBvh"],
  law: {
    statement:
      "Ray intersections, PerspectiveCamera unprojection, off-midpoint line hits, and BVH raycast match three@0.188.0.",
    authority: AUTHORITY,
    limits: "ox, oy in [-0.8, 0.8], radius in [1, 2].",
  },
  histories: {
    arbitrary: rayPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe(
      "allOk",
      checkRayParity(plan) && checkGeometryAndBvh(plan) && checkCameraLineAndNormal(plan),
    );
  },
  check: (_plan, observations, expected) => {
    const val = readObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
