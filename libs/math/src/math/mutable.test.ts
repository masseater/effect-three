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

/** @hime5 effect-three.test.mutable.flipped */
const FLIPPED = -1;

/** @hime5 effect-three.test.mutable.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.mutable.sample-table */
const SAMPLE = {
  n0: 0,
  half: 0.5,
  n1: 1,
  n2: 2,
  n3: 3,
  n4: 4,
  n5: 5,
  n6: 6,
  n7: 7,
  n8: 8,
  n9: 9,
  n10: 10,
  n16: 16,
} as const;

/** @hime5 effect-three.test.mutable.step */
const STEP = 1;

/** @hime5 effect-three.test.mutable.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.mutable.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.mutable.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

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
  ax: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  ay: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  az: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  bx: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  by: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  bz: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  px: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  py: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  pz: double({ min: -SAMPLE.n10, max: 10, noNaN: true }),
  near: double({ min: NEAR_MIN, max: NEAR_MAX, noNaN: true }),
  far: double({ min: FAR_MIN, max: FAR_MAX, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = 0;
  for (let idx = 0; idx < right.length; idx += STEP) {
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
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near,
    far,
    depthMode: "webgpu-zero-to-one",
    reversedDepth: true,
  }),
  refProj: new ThreeMat4().makePerspective(
    FLIPPED,
    WHOLE,
    WHOLE,
    FLIPPED,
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
  const midZ = -(near + far) * SAMPLE.half;
  const insideHit =
    handle.intersectsSphere({ center: vec3(NOTHING, NOTHING, midZ), radius: 1 }) ===
    refFrustum.intersectsSphere(new ThreeSphere(new ThreeVec3(NOTHING, NOTHING, midZ), WHOLE));
  const behindHit =
    handle.intersectsSphere({ center: vec3(NOTHING, NOTHING, SAMPLE.n5), radius: 0.5 }) ===
    refFrustum.intersectsSphere(
      new ThreeSphere(new ThreeVec3(NOTHING, NOTHING, SAMPLE.n5), SAMPLE.half),
    );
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
  const scaleMat = mat4MakeScale(vec3(SAMPLE.n2, SAMPLE.n3, SAMPLE.n4));
  const transMat = mat4MakeTranslation(vec3(WHOLE, SAMPLE.n2, SAMPLE.n3));
  const basisMat = mat4MakeBasis(
    vec3(NOTHING, WHOLE, NOTHING),
    vec3(FLIPPED, NOTHING, NOTHING),
    vec3(NOTHING, NOTHING, WHOLE),
  );
  const refBasis = new ThreeMat4().makeBasis(
    new ThreeVec3(NOTHING, WHOLE, NOTHING),
    new ThreeVec3(FLIPPED, NOTHING, NOTHING),
    new ThreeVec3(NOTHING, NOTHING, WHOLE),
  );
  const v4Out = vec4ApplyMat4(vec4(WHOLE, SAMPLE.n2, { zz: 3, ww: 1 }), transMat);
  const refV4 = new ThreeVec4(WHOLE, SAMPLE.n2, SAMPLE.n3, WHOLE).applyMatrix4(
    new ThreeMat4().makeTranslation(WHOLE, SAMPLE.n2, SAMPLE.n3),
  );
  const m3 = mat3FromRowMajor([
    SAMPLE.n1,
    SAMPLE.n2,
    SAMPLE.n3,
    SAMPLE.n4,
    SAMPLE.n5,
    SAMPLE.n6,
    SAMPLE.n7,
    SAMPLE.n8,
    SAMPLE.n9,
  ]);
  const refM3 = new ThreeMat3().set(
    WHOLE,
    SAMPLE.n2,
    SAMPLE.n3,
    SAMPLE.n4,
    SAMPLE.n5,
    SAMPLE.n6,
    SAMPLE.n7,
    SAMPLE.n8,
    SAMPLE.n9,
  );
  return (
    scaleMat[X_OFFSET] === SAMPLE.n2 &&
    maxGap([...basisMat], [...refBasis.elements]) <= TOL &&
    maxGap([v4Out.x, v4Out.y, v4Out.zz, v4Out.ww], [refV4.x, refV4.y, refV4.z, refV4.w]) <= TOL &&
    maxGap([...m3], [...refM3.elements]) <= TOL
  );
};

const checkPureQuatAndColorHelpers = (): boolean => {
  const rawQuat = quat(WHOLE, SAMPLE.n2, { zz: 3, ww: 4 });
  const prod = quatMultiply(rawQuat, quatInvert(rawQuat));
  const hexShort = colorFromCssHex("#3a7");
  const refShort = new ThreeColor("#3a7");
  const srgb = colorConvertLinearToSrgb(colorFromCssHex("#33aa77"));
  const refSrgb = new ThreeColor("#33aa77").convertLinearToSRGB();
  return (
    quatEquals(rawQuat, rawQuat) &&
    maxGap([prod.x, prod.y, prod.zz, prod.ww], [NOTHING, NOTHING, NOTHING, WHOLE]) <= TOL &&
    maxGap([hexShort.red, hexShort.green, hexShort.blue], [refShort.r, refShort.g, refShort.b]) <=
      TOL &&
    maxGap([srgb.red, srgb.green, srgb.blue], [refSrgb.r, refSrgb.g, refSrgb.b]) <= TOL
  );
};

const checkMutableVecsAndColor = (): boolean => {
  const v2 = createVec2(SAMPLE.n3 + SAMPLE.half, SAMPLE.n5 + SAMPLE.half).floor();
  const refV2 = new ThreeVec2(SAMPLE.n3 + SAMPLE.half, SAMPLE.n5 + SAMPLE.half).floor();
  const v3 = createVec3(WHOLE, SAMPLE.n2, SAMPLE.n3)
    .add(vec3(SAMPLE.n4, SAMPLE.n5, SAMPLE.n6))
    .multiplyScalar(SAMPLE.half);
  const refV3 = new ThreeVec3(WHOLE, SAMPLE.n2, SAMPLE.n3)
    .add(new ThreeVec3(SAMPLE.n4, SAMPLE.n5, SAMPLE.n6))
    .multiplyScalar(SAMPLE.half);
  const v4 = createVec4(WHOLE, SAMPLE.n2, { zz: 3, ww: 4 }).lerpVectors(
    vec4(NOTHING, NOTHING, { zz: 0, ww: 0 }),
    vec4(SAMPLE.n2, SAMPLE.n4, { zz: 6, ww: 8 }),
    SAMPLE.half,
  );
  const col = createColor().setHex(HEX_TEAL).convertLinearToSRGB();
  const refCol = new ThreeColor().setHex(HEX_TEAL).convertLinearToSRGB();
  const rgbCol = createColor().setRGB(SAMPLE.half, SAMPLE.half, WHOLE);
  return (
    v2.width === refV2.width &&
    v2.height === refV2.height &&
    maxGap([v3.x, v3.y, v3.zz], [refV3.x, refV3.y, refV3.z]) <= TOL &&
    v4.x === WHOLE &&
    v4.ww === SAMPLE.n4 &&
    rgbCol.red === SAMPLE.half &&
    maxGap([col.red, col.green, col.blue], [refCol.r, refCol.g, refCol.b]) <= TOL
  );
};

const checkMutableRotations = (): boolean => {
  const euler = createEuler(SAMPLE.half, WHOLE, { zz: -1, order: "YXZ" });
  const refEuler = new ThreeEuler(SAMPLE.half, WHOLE, FLIPPED, "YXZ");
  const q1 = createQuat().setFromEuler(euler);
  const refQ1 = new ThreeQuat().setFromEuler(refEuler);
  const q2 = createQuat().setFromAxisAngle(vec3(NOTHING, WHOLE, NOTHING), WHOLE);
  const slerped = q1.clone().slerp(q2, SAMPLE.half);
  const refSlerped = refQ1
    .clone()
    .slerp(
      new ThreeQuat().setFromAxisAngle(new ThreeVec3(NOTHING, WHOLE, NOTHING), WHOLE),
      SAMPLE.half,
    );
  const unitQuat = createQuat().setFromUnitVectors(
    vec3(WHOLE, NOTHING, NOTHING),
    vec3(NOTHING, WHOLE, NOTHING),
  );
  const rotVec = createVec3(WHOLE, NOTHING, NOTHING).applyQuaternion(unitQuat);
  return (
    maxGap(
      [slerped.x, slerped.y, slerped.zz, slerped.ww],
      [refSlerped.x, refSlerped.y, refSlerped.z, refSlerped.w],
    ) <= TOL && maxGap([rotVec.x, rotVec.y, rotVec.zz], [NOTHING, WHOLE, NOTHING]) <= TOL
  );
};

const checkMutableMatrices = (): boolean => {
  const q1 = createQuat().setFromEuler(createEuler(SAMPLE.half, WHOLE, { zz: -1, order: "YXZ" }));
  const mat = createMat4().compose(
    vec3(WHOLE, SAMPLE.n2, SAMPLE.n3),
    q1,
    vec3(SAMPLE.n2, SAMPLE.n3, SAMPLE.n4),
  );
  const posOut = createVec3();
  const quatOut = createQuat();
  const scaleOut = createVec3();
  mat.decompose(posOut, quatOut, scaleOut);
  const identityProd = createMat4().multiplyMatrices(mat, mat.clone().invert());
  const m3 = createMat3()
    .set([
      SAMPLE.n2,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n4,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n0,
      SAMPLE.n5,
    ])
    .invert();
  return (
    mat.elements.length === SAMPLE.n16 &&
    maxGap([posOut.x, posOut.y, posOut.zz], [SAMPLE.n1, SAMPLE.n2, SAMPLE.n3]) <= TOL &&
    maxGap([scaleOut.x, scaleOut.y, scaleOut.zz], [SAMPLE.n2, SAMPLE.n3, SAMPLE.n4]) <= TOL &&
    Math.abs((identityProd.elements[X_OFFSET] ?? NOTHING) - STEP) <= TOL &&
    Math.abs((m3.elements[X_OFFSET] ?? NOTHING) - SAMPLE.half) <= TOL
  );
};

const checkMutableBoxAndSphere = (): boolean => {
  const arr = new Float32Array([FLIPPED, SAMPLE.n0, SAMPLE.n2, SAMPLE.n3, SAMPLE.n4, SAMPLE.n6]);
  const box = createBox3().setFromArray(arr);
  const refBox = new ThreeBox3().setFromArray(arr);
  const center = createVec3();
  box.getCenter(center);
  const refCenter = refBox.getCenter(new ThreeVec3());
  const pureBox = box3FromFloatArray(arr);
  const sph = createSphere(vec3(WHOLE, SAMPLE.n2, SAMPLE.n3), SAMPLE.n2);
  return (
    maxGap([center.x, center.y, center.zz], [refCenter.x, refCenter.y, refCenter.z]) <= TOL &&
    pureBox.min.x === FLIPPED &&
    pureBox.max.zz === SAMPLE.n6 &&
    sph.radius === SAMPLE.n2
  );
};

const checkMutableFrustumWebGl = (): boolean => {
  const proj = mat4MakePerspective({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 1,
    far: 10,
    depthMode: "webgl-neg-one-to-one",
  });
  const frustum = createFrustum().setFromProjectionMatrix(proj, "webgl-neg-one-to-one");
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(
    new ThreeMat4().makePerspective(
      FLIPPED,
      WHOLE,
      WHOLE,
      FLIPPED,
      WHOLE,
      SAMPLE.n10,
      WebGLCoordinateSystem,
    ),
    WebGLCoordinateSystem,
  );
  const projected = vec3Project(vec3(NOTHING, NOTHING, -SAMPLE.n2), {
    matrixWorldInverse: mat4Identity(),
    projectionMatrix: proj,
  });
  const hookVec = createVec3().fromBufferAttribute(
    {
      array: new Uint8Array([NOTHING, NOTHING, NOTHING]),
      itemSize: 3,
      getX: () => SAMPLE.half,
      getY: () => WHOLE,
      getZ: () => FLIPPED,
    },
    NOTHING,
  );
  return (
    frustum.intersectsSphere({ center: vec3(NOTHING, NOTHING, -SAMPLE.n5), radius: 1 }) ===
      refFrustum.intersectsSphere(
        new ThreeSphere(new ThreeVec3(NOTHING, NOTHING, -SAMPLE.n5), WHOLE),
      ) &&
    Math.abs(projected.x) <= TOL &&
    Math.abs(projected.y) <= TOL &&
    hookVec.x === SAMPLE.half &&
    hookVec.y === WHOLE &&
    hookVec.zz === FLIPPED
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
    "src/math/mutable/mutable-vec3.ts#createVec3",
    "src/math/mutable/mutable-mat4.ts#createMat4",
    "src/math/mutable/mutable-frustum.ts#createFrustum",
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
