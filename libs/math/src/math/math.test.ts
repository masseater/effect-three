import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { constantFrom, double, record } from "fast-check";
import type { EulerOrder as ThreeEulerOrder } from "three";
import {
  Color as ThreeColor,
  Euler as ThreeEuler,
  Matrix4 as ThreeMatrix4,
  Quaternion as ThreeQuaternion,
  SRGBColorSpace,
  Vector3 as ThreeVector3,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "three";

import { colorFromHex, colorFromHsl } from "./color.ts";
import { mat4Compose, mat4Determinant, mat4Invert } from "./mat.ts";
import {
  orthographicWebGl,
  orthographicWebGpu,
  perspectiveWebGl,
  perspectiveWebGpu,
} from "./projections.ts";
import { euler, quatFromEuler, quatSlerp, vec3ApplyQuat } from "./rotation.ts";
import { vec3 } from "./vec3.ts";

/** @hime5 effect-three.test.math.zero */
const ZERO = 0;

/** @hime5 effect-three.test.math.one */
const ONE = 1;

/** @hime5 effect-three.test.math.runs */
const RUNS = 100;

/** @hime5 effect-three.test.math.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.math.authority */
const AUTHORITY = "three@0.188.0 Matrix4, Quaternion, Euler, Vector3, and Color";

/** @hime5 effect-three.test.math.coord-bound */
const COORD_BOUND = 20;

/** @hime5 effect-three.test.math.angle-bound */
const ANGLE_BOUND = Math.PI;

/** @hime5 effect-three.test.math.scale-min */
const SCALE_MIN = 0.25;

/** @hime5 effect-three.test.math.scale-max */
const SCALE_MAX = 4;

/** @hime5 effect-three.test.math.near-min */
const NEAR_MIN = 0.05;

/** @hime5 effect-three.test.math.near-max */
const NEAR_MAX = 2;

/** @hime5 effect-three.test.math.far-min */
const FAR_MIN = 10;

/** @hime5 effect-three.test.math.far-max */
const FAR_MAX = 500;

/** @hime5 effect-three.test.math.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.math.hex-red */
const HEX_RED = 3_377_356;

/** @hime5 effect-three.test.math.orders */
const EULER_ORDERS: readonly ThreeEulerOrder[] = ["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"];

/** @hime5 effect-three.test.math.plan */
interface MathPlan {
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly order: ThreeEulerOrder;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly near: number;
  readonly far: number;
  readonly alpha: number;
  readonly hue: number;
  readonly sat: number;
  readonly lit: number;
}

/** @hime5 effect-three.test.math.unit-arb */
const unitArb = double({ min: ZERO, max: ONE, noNaN: true });

/** @hime5 effect-three.test.math.angle-arb */
const angleArb = double({ min: -ANGLE_BOUND, max: ANGLE_BOUND, noNaN: true });

/** @hime5 effect-three.test.math.transform-arb */
const transformArb = record({
  posX: double({ min: -COORD_BOUND, max: COORD_BOUND, noNaN: true }),
  posY: double({ min: -COORD_BOUND, max: COORD_BOUND, noNaN: true }),
  posZ: double({ min: -COORD_BOUND, max: COORD_BOUND, noNaN: true }),
  rotX: angleArb,
  rotY: angleArb,
  rotZ: angleArb,
  order: constantFrom(...EULER_ORDERS),
  scaleX: double({ min: SCALE_MIN, max: SCALE_MAX, noNaN: true }),
  scaleY: double({ min: SCALE_MIN, max: SCALE_MAX, noNaN: true }),
  scaleZ: double({ min: SCALE_MIN, max: SCALE_MAX, noNaN: true }),
  near: double({ min: NEAR_MIN, max: NEAR_MAX, noNaN: true }),
  far: double({ min: FAR_MIN, max: FAR_MAX, noNaN: true }),
  alpha: unitArb,
  hue: unitArb,
  sat: unitArb,
  lit: unitArb,
});

const arrayDiff = (left: readonly number[], right: readonly number[]): number => {
  let worst = ZERO;
  for (let index = ZERO; index < right.length; index += ONE) {
    const gap = Math.abs((left[index] ?? Number.NaN) - (right[index] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const projectionGap = (near: number, far: number): number => {
  const refGlP = new ThreeMatrix4().makePerspective(
    -ONE,
    ONE,
    ONE,
    -ONE,
    near,
    far,
    WebGLCoordinateSystem,
  );
  const refGpuP = new ThreeMatrix4().makePerspective(
    -ONE,
    ONE,
    ONE,
    -ONE,
    near,
    far,
    WebGPUCoordinateSystem,
  );
  const refGlO = new ThreeMatrix4().makeOrthographic(
    -ONE,
    ONE,
    ONE,
    -ONE,
    near,
    far,
    WebGLCoordinateSystem,
  );
  const refGpuO = new ThreeMatrix4().makeOrthographic(
    -ONE,
    ONE,
    ONE,
    -ONE,
    near,
    far,
    WebGPUCoordinateSystem,
  );
  return Math.max(
    arrayDiff(perspectiveWebGl(-ONE, ONE, ONE, -ONE, near, far), refGlP.elements),
    arrayDiff(perspectiveWebGpu(-ONE, ONE, ONE, -ONE, near, far), refGpuP.elements),
    arrayDiff(orthographicWebGl(-ONE, ONE, ONE, -ONE, near, far), refGlO.elements),
    arrayDiff(orthographicWebGpu(-ONE, ONE, ONE, -ONE, near, far), refGpuO.elements),
  );
};

const colorGap = (plan: MathPlan): number => {
  const refHex = new ThreeColor().setHex(HEX_RED, SRGBColorSpace);
  const refHsl = new ThreeColor().setHSL(plan.hue, plan.sat, plan.lit);
  const ownHex = colorFromHex(HEX_RED);
  const ownHsl = colorFromHsl(plan.hue, plan.sat, plan.lit);
  return Math.max(
    arrayDiff([ownHex.red, ownHex.green, ownHex.blue], [refHex.r, refHex.g, refHex.b]),
    arrayDiff([ownHsl.red, ownHsl.green, ownHsl.blue], [refHsl.r, refHsl.g, refHsl.b]),
  );
};

const buildThreeTransformRef = (
  plan: MathPlan,
): Readonly<{
  refQ: ThreeQuaternion;
  refM: ThreeMatrix4;
  refRot: ThreeVector3;
  refSlerp: ThreeQuaternion;
}> => {
  const refQ = new ThreeQuaternion().setFromEuler(
    new ThreeEuler(plan.rotX, plan.rotY, plan.rotZ, plan.order),
  );
  const refM = new ThreeMatrix4().compose(
    new ThreeVector3(plan.posX, plan.posY, plan.posZ),
    refQ,
    new ThreeVector3(plan.scaleX, plan.scaleY, plan.scaleZ),
  );
  return {
    refQ,
    refM,
    refRot: new ThreeVector3(plan.posX, plan.posY, plan.posZ).applyQuaternion(refQ),
    refSlerp: new ThreeQuaternion().slerp(refQ, plan.alpha),
  };
};

const transformGap = (plan: MathPlan): Readonly<{ detAbs: number; gap: number }> => {
  const { refQ, refM, refRot, refSlerp } = buildThreeTransformRef(plan);
  const ownQ = quatFromEuler(euler(plan.rotX, plan.rotY, { zz: plan.rotZ, order: plan.order }));
  const pos = vec3(plan.posX, plan.posY, plan.posZ);
  const ownM = mat4Compose(pos, ownQ, vec3(plan.scaleX, plan.scaleY, plan.scaleZ));
  const ownRot = vec3ApplyQuat(pos, ownQ);
  const ownSlerp = quatSlerp({ x: ZERO, y: ZERO, zz: ZERO, ww: ONE }, ownQ, plan.alpha);
  const gap = Math.max(
    arrayDiff([ownQ.x, ownQ.y, ownQ.zz, ownQ.ww], [refQ.x, refQ.y, refQ.z, refQ.w]),
    arrayDiff(ownM, refM.elements),
    arrayDiff(mat4Invert(ownM), refM.clone().invert().elements),
    Math.abs(mat4Determinant(ownM) - refM.determinant()),
    arrayDiff([ownRot.x, ownRot.y, ownRot.zz], [refRot.x, refRot.y, refRot.z]),
    arrayDiff(
      [ownSlerp.x, ownSlerp.y, ownSlerp.zz, ownSlerp.ww],
      [refSlerp.x, refSlerp.y, refSlerp.z, refSlerp.w],
    ),
  );
  return { detAbs: Math.abs(mat4Determinant(ownM)), gap };
};

const readMathObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.math.matches-three-transforms-projections-and-color",
  owns: [
    "src/math/mat.ts#mat4Compose",
    "src/math/projections.ts#perspectiveWebGpu",
    "src/math/projections.ts#perspectiveWebGl",
    "src/math/rotation.ts#quatFromEuler",
    "src/math/color.ts#colorFromHex",
  ],
  law: {
    statement:
      "Composing, inverting, rotating, projecting in WebGL2 [-1,1] and WebGPU [0,1], slerping, and converting sRGB hex and HSL colors match three@0.188.0 within 1e-4.",
    authority: AUTHORITY,
    limits:
      "Coordinates bounded to [-20, 20], scale to [0.25, 4], near to [0.05, 2], far to [10, 500].",
  },
  histories: {
    arbitrary: transformArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    scaleDetAbs: plan.scaleX * plan.scaleY * plan.scaleZ,
    parityOk: true,
  }),
  driver: (plan, observe) => {
    const tr = transformGap(plan);
    const worst = Math.max(tr.gap, projectionGap(plan.near, plan.far), colorGap(plan));
    observe("scaleDetAbs", tr.detAbs);
    observe("parityOk", worst <= TOLERANCE);
  },
  check: (_plan, observations, expected) => {
    const detActual = readMathObs(observations, "scaleDetAbs");
    const tol = Math.max(TOLERANCE, expected.scaleDetAbs * TOLERANCE);
    if (!Predicate.isNumber(detActual) || Math.abs(detActual - expected.scaleDetAbs) > tol) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("scaleDetAbs", "compose determinant magnitude", detActual, expected.scaleDetAbs),
        ),
        () => pass,
      );
    }
    const okActual = readMathObs(observations, "parityOk");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs("parityOk", "three@0.188.0 math parity", okActual, expected.parityOk),
      ),
      () => pass,
    );
  },
});
