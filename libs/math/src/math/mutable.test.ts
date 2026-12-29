import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  Box3 as ThreeBox3,
  Color as ThreeColor,
  Euler as ThreeEuler,
  Frustum as ThreeFrustum,
  Line3 as ThreeLine3,
  Matrix3 as ThreeMat3,
  Matrix4 as ThreeMat4,
  Quaternion as ThreeQuat,
  Sphere as ThreeSphere,
  Vector2 as ThreeVec2,
  Vector3 as ThreeVec3,
  Vector4 as ThreeVec4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "three";

import {
  box3FromFloatArray,
  colorConvertLinearToSrgb,
  colorFromCssHex,
  createBox3,
  createColor,
  createEuler,
  createFrustum,
  createLine3,
  createMat3,
  createMat4,
  createQuat,
  createSphere,
  createVec2,
  createVec3,
  createVec4,
  frustumFromProjection,
  line3,
  line3ClosestPointToPoint,
  mat3FromRowMajor,
  mat4Identity,
  mat4MakeBasis,
  mat4MakePerspective,
  mat4MakeScale,
  mat4MakeTranslation,
  quat,
  quatEquals,
  quatInvert,
  quatMultiply,
  vec3,
  vec3Project,
  vec4,
  vec4ApplyMat4,
} from "./index.ts";

/** @hime5 effect-three.test.mutable.zero */
const ZERO = 0;

/** @hime5 effect-three.test.mutable.neg-one */
const NEG_ONE = -1;

/** @hime5 effect-three.test.mutable.half */
const HALF = 0.5;

/** @hime5 effect-three.test.mutable.one */
const ONE = 1;

/** @hime5 effect-three.test.mutable.two */
const TWO = 2;

/** @hime5 effect-three.test.mutable.three */
const THREE = 3;

/** @hime5 effect-three.test.mutable.four */
const FOUR = 4;

/** @hime5 effect-three.test.mutable.five */
const FIVE = 5;

/** @hime5 effect-three.test.mutable.six */
const SIX = 6;

/** @hime5 effect-three.test.mutable.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.mutable.eight */
const EIGHT = 8;

/** @hime5 effect-three.test.mutable.nine */
const NINE = 9;

/** @hime5 effect-three.test.mutable.ten */
const TEN = 10;

/** @hime5 effect-three.test.mutable.sixteen */
const SIXTEEN = 16;

/** @hime5 effect-three.test.mutable.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.mutable.authority */
const AUTHORITY = "three@0.188.0 mutable math handles, Frustum reversedDepth, and Line3";

/** @hime5 effect-three.test.mutable.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.mutable.near-min */
const NEAR_MIN = 0.1;

/** @hime5 effect-three.test.mutable.near-max */
const NEAR_MAX = 2;

/** @hime5 effect-three.test.mutable.far-min */
const FAR_MIN = 10;

/** @hime5 effect-three.test.mutable.far-max */
const FAR_MAX = 200;

/** @hime5 effect-three.test.mutable.hex-teal */
const HEX_TEAL = 0x33_88_77;

/** @hime5 effect-three.test.mutable.plan-arb */
const planArb = record({
  ax: double({ min: -TEN, max: TEN, noNaN: true }),
  ay: double({ min: -TEN, max: TEN, noNaN: true }),
  az: double({ min: -TEN, max: TEN, noNaN: true }),
  bx: double({ min: -TEN, max: TEN, noNaN: true }),
  by: double({ min: -TEN, max: TEN, noNaN: true }),
  bz: double({ min: -TEN, max: TEN, noNaN: true }),
  px: double({ min: -TEN, max: TEN, noNaN: true }),
  py: double({ min: -TEN, max: TEN, noNaN: true }),
  pz: double({ min: -TEN, max: TEN, noNaN: true }),
  near: double({ min: NEAR_MIN, max: NEAR_MAX, noNaN: true }),
  far: double({ min: FAR_MIN, max: FAR_MAX, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = ZERO;
  for (let idx = ZERO; idx < right.length; idx += ONE) {
    const delta = Math.abs((left[idx] ?? Number.NaN) - (right[idx] ?? Number.NaN));
    if (Number.isNaN(delta) || delta > worst) {
      worst = delta;
    }
  }
  return worst;
};

const flattenOwnFrustum = (planes: ReturnType<typeof frustumFromProjection>): readonly number[] => {
  const out: number[] = [];
  for (const side of planes) {
    out.push(side.normal.x, side.normal.y, side.normal.zz, side.constant);
  }
  return out;
};

const flattenRefFrustum = (
  planes: readonly ThreeFrustum["planes"][number][],
): readonly number[] => {
  const out: number[] = [];
  for (const side of planes) {
    out.push(side.normal.x, side.normal.y, side.normal.z, side.constant);
  }
  return out;
};

const makeRevProjPair = (
  near: number,
  far: number,
): Readonly<{ ownProj: ReturnType<typeof mat4MakePerspective>; refProj: ThreeMat4 }> => ({
  ownProj: mat4MakePerspective({
    left: NEG_ONE,
    right: ONE,
    top: ONE,
    bottom: NEG_ONE,
    near,
    far,
    depthMode: "webgpu-zero-to-one",
    reversedDepth: true,
  }),
  refProj: new ThreeMat4().makePerspective(
    NEG_ONE,
    ONE,
    ONE,
    NEG_ONE,
    near,
    far,
    WebGPUCoordinateSystem,
    true,
  ),
});

const checkFrustumPlanesGap = (near: number, far: number): boolean => {
  const { ownProj, refProj } = makeRevProjPair(near, far);
  const ownFrustum = frustumFromProjection(ownProj, "webgpu-zero-to-one", true);
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(
    refProj,
    WebGPUCoordinateSystem,
    true,
  );
  return maxGap(flattenOwnFrustum(ownFrustum), flattenRefFrustum(refFrustum.planes)) <= TOL;
};

const checkFrustumReversedHits = (near: number, far: number): boolean => {
  const { ownProj, refProj } = makeRevProjPair(near, far);
  const handle = createFrustum().setFromProjectionMatrix(ownProj, "webgpu-zero-to-one", true);
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(
    refProj,
    WebGPUCoordinateSystem,
    true,
  );
  const midZ = -(near + far) * HALF;
  const insideHit =
    handle.intersectsSphere({ center: vec3(ZERO, ZERO, midZ), radius: ONE }) ===
    refFrustum.intersectsSphere(new ThreeSphere(new ThreeVec3(ZERO, ZERO, midZ), ONE));
  const behindHit =
    handle.intersectsSphere({ center: vec3(ZERO, ZERO, FIVE), radius: HALF }) ===
    refFrustum.intersectsSphere(new ThreeSphere(new ThreeVec3(ZERO, ZERO, FIVE), HALF));
  return insideHit && behindHit;
};

const checkLine3Closest = (
  plan: Readonly<{
    ax: number;
    ay: number;
    az: number;
    bx: number;
    by: number;
    bz: number;
    px: number;
    py: number;
    pz: number;
  }>,
): boolean => {
  const ownLine = line3(vec3(plan.ax, plan.ay, plan.az), vec3(plan.bx, plan.by, plan.bz));
  const refLine = new ThreeLine3(
    new ThreeVec3(plan.ax, plan.ay, plan.az),
    new ThreeVec3(plan.bx, plan.by, plan.bz),
  );
  const pt = vec3(plan.px, plan.py, plan.pz);
  const refPt = new ThreeVec3(plan.px, plan.py, plan.pz);
  const clampedOwn = line3ClosestPointToPoint(ownLine, pt, true);
  const clampedRef = refLine.closestPointToPoint(refPt, true, new ThreeVec3());
  const reusable = createVec3();
  const freeOwn = createLine3(ownLine.start, ownLine.end).closestPointToPoint(pt, false, reusable);
  const freeRef = refLine.closestPointToPoint(refPt, false, new ThreeVec3());
  return (
    freeOwn === reusable &&
    maxGap(
      [clampedOwn.x, clampedOwn.y, clampedOwn.zz],
      [clampedRef.x, clampedRef.y, clampedRef.z],
    ) <= TOL &&
    maxGap([freeOwn.x, freeOwn.y, freeOwn.zz], [freeRef.x, freeRef.y, freeRef.z]) <= TOL
  );
};

const checkPureMatrixHelpers = (): boolean => {
  const scaleMat = mat4MakeScale(vec3(TWO, THREE, FOUR));
  const transMat = mat4MakeTranslation(vec3(ONE, TWO, THREE));
  const basisMat = mat4MakeBasis(
    vec3(ZERO, ONE, ZERO),
    vec3(NEG_ONE, ZERO, ZERO),
    vec3(ZERO, ZERO, ONE),
  );
  const refBasis = new ThreeMat4().makeBasis(
    new ThreeVec3(ZERO, ONE, ZERO),
    new ThreeVec3(NEG_ONE, ZERO, ZERO),
    new ThreeVec3(ZERO, ZERO, ONE),
  );
  const v4Out = vec4ApplyMat4(vec4(ONE, TWO, { zz: THREE, ww: ONE }), transMat);
  const refV4 = new ThreeVec4(ONE, TWO, THREE, ONE).applyMatrix4(
    new ThreeMat4().makeTranslation(ONE, TWO, THREE),
  );
  const m3 = mat3FromRowMajor([ONE, TWO, THREE, FOUR, FIVE, SIX, SEVEN, EIGHT, NINE]);
  const refM3 = new ThreeMat3().set(ONE, TWO, THREE, FOUR, FIVE, SIX, SEVEN, EIGHT, NINE);
  return (
    scaleMat[ZERO] === TWO &&
    maxGap([...basisMat], [...refBasis.elements]) <= TOL &&
    maxGap([v4Out.x, v4Out.y, v4Out.zz, v4Out.ww], [refV4.x, refV4.y, refV4.z, refV4.w]) <= TOL &&
    maxGap([...m3], [...refM3.elements]) <= TOL
  );
};

const checkPureQuatAndColorHelpers = (): boolean => {
  const rawQuat = quat(ONE, TWO, { zz: THREE, ww: FOUR });
  const prod = quatMultiply(rawQuat, quatInvert(rawQuat));
  const hexShort = colorFromCssHex("#3a7");
  const refShort = new ThreeColor("#3a7");
  const srgb = colorConvertLinearToSrgb(colorFromCssHex("#33aa77"));
  const refSrgb = new ThreeColor("#33aa77").convertLinearToSRGB();
  return (
    quatEquals(rawQuat, rawQuat) &&
    maxGap([prod.x, prod.y, prod.zz, prod.ww], [ZERO, ZERO, ZERO, ONE]) <= TOL &&
    maxGap([hexShort.red, hexShort.green, hexShort.blue], [refShort.r, refShort.g, refShort.b]) <=
      TOL &&
    maxGap([srgb.red, srgb.green, srgb.blue], [refSrgb.r, refSrgb.g, refSrgb.b]) <= TOL
  );
};

const checkMutableVecsAndColor = (): boolean => {
  const v2 = createVec2(THREE + HALF, FIVE + HALF).floor();
  const refV2 = new ThreeVec2(THREE + HALF, FIVE + HALF).floor();
  const v3 = createVec3(ONE, TWO, THREE)
    .add(vec3(FOUR, FIVE, SIX))
    .multiplyScalar(HALF);
  const refV3 = new ThreeVec3(ONE, TWO, THREE)
    .add(new ThreeVec3(FOUR, FIVE, SIX))
    .multiplyScalar(HALF);
  const v4 = createVec4(ONE, TWO, { zz: THREE, ww: FOUR }).lerpVectors(
    vec4(ZERO, ZERO, { zz: ZERO, ww: ZERO }),
    vec4(TWO, FOUR, { zz: SIX, ww: EIGHT }),
    HALF,
  );
  const col = createColor().setHex(HEX_TEAL).convertLinearToSRGB();
  const refCol = new ThreeColor().setHex(HEX_TEAL).convertLinearToSRGB();
  const rgbCol = createColor().setRGB(HALF, HALF, ONE);
  return (
    v2.width === refV2.width &&
    v2.height === refV2.height &&
    maxGap([v3.x, v3.y, v3.zz], [refV3.x, refV3.y, refV3.z]) <= TOL &&
    v4.x === ONE &&
    v4.ww === FOUR &&
    rgbCol.red === HALF &&
    maxGap([col.red, col.green, col.blue], [refCol.r, refCol.g, refCol.b]) <= TOL
  );
};

const checkMutableRotations = (): boolean => {
  const euler = createEuler(HALF, ONE, { zz: NEG_ONE, order: "YXZ" });
  const refEuler = new ThreeEuler(HALF, ONE, NEG_ONE, "YXZ");
  const q1 = createQuat().setFromEuler(euler);
  const refQ1 = new ThreeQuat().setFromEuler(refEuler);
  const q2 = createQuat().setFromAxisAngle(vec3(ZERO, ONE, ZERO), ONE);
  const slerped = q1.clone().slerp(q2, HALF);
  const refSlerped = refQ1
    .clone()
    .slerp(new ThreeQuat().setFromAxisAngle(new ThreeVec3(ZERO, ONE, ZERO), ONE), HALF);
  const unitQuat = createQuat().setFromUnitVectors(vec3(ONE, ZERO, ZERO), vec3(ZERO, ONE, ZERO));
  const rotVec = createVec3(ONE, ZERO, ZERO).applyQuaternion(unitQuat);
  return (
    maxGap(
      [slerped.x, slerped.y, slerped.zz, slerped.ww],
      [refSlerped.x, refSlerped.y, refSlerped.z, refSlerped.w],
    ) <= TOL && maxGap([rotVec.x, rotVec.y, rotVec.zz], [ZERO, ONE, ZERO]) <= TOL
  );
};

const checkMutableMatrices = (): boolean => {
  const q1 = createQuat().setFromEuler(createEuler(HALF, ONE, { zz: NEG_ONE, order: "YXZ" }));
  const mat = createMat4().compose(vec3(ONE, TWO, THREE), q1, vec3(TWO, THREE, FOUR));
  const posOut = createVec3();
  const quatOut = createQuat();
  const scaleOut = createVec3();
  mat.decompose(posOut, quatOut, scaleOut);
  const identityProd = createMat4().multiplyMatrices(mat, mat.clone().invert());
  const m3 = createMat3().set([TWO, ZERO, ZERO, ZERO, FOUR, ZERO, ZERO, ZERO, FIVE]).invert();
  return (
    mat.elements.length === SIXTEEN &&
    maxGap([posOut.x, posOut.y, posOut.zz], [ONE, TWO, THREE]) <= TOL &&
    maxGap([scaleOut.x, scaleOut.y, scaleOut.zz], [TWO, THREE, FOUR]) <= TOL &&
    Math.abs((identityProd.elements[ZERO] ?? ZERO) - ONE) <= TOL &&
    Math.abs((m3.elements[ZERO] ?? ZERO) - HALF) <= TOL
  );
};

const checkMutableBoxAndSphere = (): boolean => {
  const arr = new Float32Array([NEG_ONE, ZERO, TWO, THREE, FOUR, SIX]);
  const box = createBox3().setFromArray(arr);
  const refBox = new ThreeBox3().setFromArray(arr);
  const center = createVec3();
  box.getCenter(center);
  const refCenter = refBox.getCenter(new ThreeVec3());
  const pureBox = box3FromFloatArray(arr);
  const sph = createSphere(vec3(ONE, TWO, THREE), TWO);
  return (
    maxGap([center.x, center.y, center.zz], [refCenter.x, refCenter.y, refCenter.z]) <= TOL &&
    pureBox.min.x === NEG_ONE &&
    pureBox.max.zz === SIX &&
    sph.radius === TWO
  );
};

const checkMutableFrustumWebGl = (): boolean => {
  const proj = mat4MakePerspective({
    left: NEG_ONE,
    right: ONE,
    top: ONE,
    bottom: NEG_ONE,
    near: ONE,
    far: TEN,
    depthMode: "webgl-neg-one-to-one",
  });
  const frustum = createFrustum().setFromProjectionMatrix(proj, "webgl-neg-one-to-one");
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(
    new ThreeMat4().makePerspective(NEG_ONE, ONE, ONE, NEG_ONE, ONE, TEN, WebGLCoordinateSystem),
    WebGLCoordinateSystem,
  );
  const projected = vec3Project(vec3(ZERO, ZERO, -TWO), {
    matrixWorldInverse: mat4Identity(),
    projectionMatrix: proj,
  });
  const hookVec = createVec3().fromBufferAttribute(
    {
      array: new Uint8Array([ZERO, ZERO, ZERO]),
      itemSize: THREE,
      getX: () => HALF,
      getY: () => ONE,
      getZ: () => NEG_ONE,
    },
    ZERO,
  );
  return (
    frustum.intersectsSphere({ center: vec3(ZERO, ZERO, -FIVE), radius: ONE }) ===
      refFrustum.intersectsSphere(new ThreeSphere(new ThreeVec3(ZERO, ZERO, -FIVE), ONE)) &&
    Math.abs(projected.x) <= TOL &&
    Math.abs(projected.y) <= TOL &&
    hookVec.x === HALF &&
    hookVec.y === ONE &&
    hookVec.zz === NEG_ONE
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
  id: "effect-three.math.mutable-and-pure-parity",
  owns: [
    "src/math/coords.ts#frustumFromProjection",
    "src/math/bounds.ts#line3ClosestPointToPoint",
    "src/math/mutable-vec3.ts#createVec3",
    "src/math/mutable-mat4.ts#createMat4",
    "src/math/mutable-frustum.ts#createFrustum",
  ],
  law: {
    statement:
      "Mutable math handles, reversedDepth frustum extraction, Line3 closestPointToPoint, and pure matrix/quat/color helpers match three@0.188.0 within 1e-4.",
    authority: AUTHORITY,
    limits: "Coordinates in [-10, 10], near in [0.1, 2], far in [10, 200].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe(
      "reversedFrustum",
      checkFrustumPlanesGap(plan.near, plan.far) && checkFrustumReversedHits(plan.near, plan.far),
    );
    observe("line3", checkLine3Closest(plan));
    observe("pureHelpers", checkPureMatrixHelpers() && checkPureQuatAndColorHelpers());
    observe("vecsAndColor", checkMutableVecsAndColor());
    observe("matsAndRot", checkMutableRotations() && checkMutableMatrices());
    observe("bounds", checkMutableBoxAndSphere() && checkMutableFrustumWebGl());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = [
      "reversedFrustum",
      "line3",
      "pureHelpers",
      "vecsAndColor",
      "matsAndRot",
      "bounds",
    ];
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
