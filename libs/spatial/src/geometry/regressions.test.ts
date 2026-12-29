import { curveFrenetFrames } from "@effect-three/math/curves";
import {
  frustumFromProjection,
  mat4LookAt,
  perspectiveWebGpu,
  vec3,
} from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate, Record as EffRecord } from "effect";
import {
  CatmullRomCurve3,
  CylinderGeometry,
  Frustum as ThreeFrustum,
  Matrix4 as ThreeMatrix4,
  PerspectiveCamera as ThreePerspective,
  SphereGeometry,
  TorusKnotGeometry,
  Vector3 as ThreeVec3,
  WebGPUCoordinateSystem,
} from "three";

import { cameraLookAt, perspectiveCamera } from "#/cameras/index.ts";
import type { BufferGeometry, NumericTypedArray } from "#/types.ts";

import {
  boxGeometry,
  circleGeometry,
  computeBoundingSphere,
  computeTangents,
  cylinderGeometry,
  edgeSplitGeometry,
  extrudeGeometry,
  ringGeometry,
  sphereGeometry,
  torusKnotGeometry,
} from "./index.ts";

/** @hime5 effect-three.test.regressions.zero */
const ZERO = 0;

/** @hime5 effect-three.test.regressions.one */
const ONE = 1;

/** @hime5 effect-three.test.regressions.two */
const TWO = 2;

/** @hime5 effect-three.test.regressions.three */
const THREE = 3;

/** @hime5 effect-three.test.regressions.five */
const FIVE = 5;

/** @hime5 effect-three.test.regressions.six */
const SIX = 6;

/** @hime5 effect-three.test.regressions.authority */
const AUTHORITY = "three@0.188.0 Stage 5 equivalence review findings";

/** @hime5 effect-three.test.regressions.tol */
const TOL = 1e-3;

/** @hime5 effect-three.test.regressions.knot-tol */
const KNOT_TOL = 0.02;

/** @hime5 effect-three.test.regressions.near */
const NEAR = 0.1;

/** @hime5 effect-three.test.regressions.far */
const FAR = 100;

/** @hime5 effect-three.test.regressions.segments */
const SEGS = 16;

const hasNaN = (values: ArrayLike<number>): boolean => {
  for (let index = ZERO; index < values.length; index += ONE) {
    if (Number.isNaN(values[index] ?? ZERO)) {
      return true;
    }
  }
  return false;
};

const triVertex = (
  pos: NumericTypedArray,
  idx: number,
): Readonly<{ ax: number; ay: number; az: number }> => ({
  ax: pos[idx] ?? ZERO,
  ay: pos[idx + ONE] ?? ZERO,
  az: pos[idx + TWO] ?? ZERO,
});

const triVolume = (pos: NumericTypedArray, indices: readonly [number, number, number]): number => {
  const first = triVertex(pos, indices[ZERO]);
  const second = triVertex(pos, indices[ONE]);
  const third = triVertex(pos, indices[TWO]);
  return (
    first.ax * (second.ay * third.az - second.az * third.ay) +
    first.ay * (second.az * third.ax - second.ax * third.az) +
    first.az * (second.ax * third.ay - second.ay * third.ax)
  );
};

const triIndexAt = (array: NumericTypedArray, offset: number): number =>
  (array[offset] ?? ZERO) * THREE;

const signedVolumeOf = (geom: BufferGeometry): number => {
  const posOpt = EffRecord.get(geom.attributes, "position");
  if (Option.isNone(posOpt) || Option.isNone(geom.index)) {
    return ZERO;
  }
  const idx = geom.index.value;
  const tris = Math.floor(idx.count / THREE);
  let sum = ZERO;
  for (let tri = ZERO; tri < tris; tri += ONE) {
    const base = tri * THREE;
    sum += triVolume(posOpt.value.array, [
      triIndexAt(idx.array, base),
      triIndexAt(idx.array, base + ONE),
      triIndexAt(idx.array, base + TWO),
    ]);
  }
  return sum / SIX;
};

const attrOf = (geom: BufferGeometry, key: string): ArrayLike<number> =>
  Option.match(EffRecord.get(geom.attributes, key), {
    onNone: () => [],
    onSome: (attr) => attr.array,
  });

const checkFrustumNear = (): boolean => {
  const gpuRef = new ThreeMatrix4().makePerspective(
    -ONE,
    ONE,
    ONE,
    -ONE,
    NEAR,
    FAR,
    WebGPUCoordinateSystem,
  );
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(gpuRef, WebGPUCoordinateSystem);
  const ownFrustum = frustumFromProjection(
    perspectiveWebGpu(-ONE, ONE, ONE, -ONE, NEAR, FAR),
    "webgpu-zero-to-one",
  );
  const refConst = Option.match(Option.fromUndefinedOr(refFrustum.planes[FIVE]), {
    onNone: () => ZERO,
    onSome: (plane) => plane.constant,
  });
  return Math.abs(ownFrustum[FIVE].constant - refConst) <= TOL;
};

const checkLookAtAndFrenet = (): boolean => {
  const lookRef = new ThreeMatrix4().lookAt(
    new ThreeVec3(ZERO, FIVE, ZERO),
    new ThreeVec3(ZERO, ZERO, ZERO),
    new ThreeVec3(ZERO, ONE, ZERO),
  );
  const lookOwn = mat4LookAt(vec3(ZERO, FIVE, ZERO), vec3(ZERO, ZERO, ZERO), vec3(ZERO, ONE, ZERO));
  const lookOk = Math.abs(lookOwn[ZERO] - lookRef.elements[ZERO]) <= TOL;
  const circle = new CatmullRomCurve3(
    [
      new ThreeVec3(ONE, ZERO, ZERO),
      new ThreeVec3(ZERO, ONE, ZERO),
      new ThreeVec3(-ONE, ZERO, ZERO),
      new ThreeVec3(ZERO, -ONE, ZERO),
    ],
    true,
  );
  const refFrenet = circle.computeFrenetFrames(SEGS, true);
  const ownFrenet = curveFrenetFrames(
    (param) => vec3(Math.cos(param * Math.PI * TWO), Math.sin(param * Math.PI * TWO), ZERO),
    SEGS,
    true,
  );
  const ownZ = Option.match(Option.fromUndefinedOr(ownFrenet.normals[ZERO]), {
    onNone: () => ZERO,
    onSome: (item) => item.zz,
  });
  const refZ = Option.match(Option.fromUndefinedOr(refFrenet.normals[ZERO]), {
    onNone: () => ZERO,
    onSome: (item) => item.z,
  });
  return lookOk && Math.sign(ownZ) === Math.sign(refZ);
};

const checkFrustumAndFrenet = (): boolean => checkFrustumNear() && checkLookAtAndFrenet();

const checkKnotAndSphere = (): boolean => {
  const refKnot = new TorusKnotGeometry();
  refKnot.computeBoundingBox();
  const knotMaxY = Option.match(torusKnotGeometry().boundingBox, {
    onNone: () => ZERO,
    onSome: (box) => box.max.y,
  });
  const refKnotMaxY = Option.match(Option.fromNullishOr(refKnot.boundingBox), {
    onNone: () => ZERO,
    onSome: (box) => box.max.y,
  });
  const refSphere = new SphereGeometry(ONE, SEGS, SEGS);
  refSphere.computeBoundingSphere();
  const refSphereRadius = Option.match(Option.fromNullishOr(refSphere.boundingSphere), {
    onNone: () => ZERO,
    onSome: (sphere) => sphere.radius,
  });
  const ownRadius = computeBoundingSphere(sphereGeometry(ONE, SEGS, SEGS)).radius;
  return (
    Math.abs(knotMaxY - refKnotMaxY) <= KNOT_TOL && Math.abs(ownRadius - refSphereRadius) <= TOL
  );
};

const positionCount = (geom: BufferGeometry): number =>
  Option.match(EffRecord.get(geom.attributes, "position"), {
    onNone: () => ZERO,
    onSome: (attr) => attr.count,
  });

const checkSplitAndTangents = (): boolean => {
  const box = boxGeometry();
  const smooth = edgeSplitGeometry(box, Math.PI);
  const sharp = edgeSplitGeometry(box, ZERO);
  const tangentBox = computeTangents(box);
  const tanArr = attrOf(tangentBox, "tangent");
  const normArr = attrOf(tangentBox, "normal");
  const dotNT =
    (tanArr[ZERO] ?? ZERO) * (normArr[ZERO] ?? ZERO) +
    (tanArr[ONE] ?? ZERO) * (normArr[ONE] ?? ZERO) +
    (tanArr[TWO] ?? ZERO) * (normArr[TWO] ?? ZERO);
  return positionCount(smooth) <= positionCount(sharp) && Math.abs(dotNT) <= TOL;
};

const checkGeometryRegressions = (): boolean => {
  const cwExtrude = extrudeGeometry(
    [vec3(ZERO, ZERO, ZERO), vec3(ZERO, ONE, ZERO), vec3(ONE, ONE, ZERO), vec3(ONE, ZERO, ZERO)],
    ONE,
  );
  return checkKnotAndSphere() && signedVolumeOf(cwExtrude) > ZERO && checkSplitAndTangents();
};

const checkGuardsAndCamera = (): boolean => {
  const zeroNaNs =
    hasNaN(attrOf(circleGeometry(ZERO), "uv")) ||
    hasNaN(attrOf(ringGeometry(ZERO, ZERO), "uv")) ||
    hasNaN(attrOf(cylinderGeometry({ radiusTop: ONE, radiusBottom: ONE, height: ZERO }), "normal"));
  const refCam = new ThreePerspective();
  refCam.position.set(ZERO, ZERO, FIVE);
  refCam.lookAt(FIVE, ZERO, ZERO);
  const ownCam = cameraLookAt(
    perspectiveCamera({ position: vec3(ZERO, ZERO, FIVE) }),
    vec3(FIVE, ZERO, ZERO),
  );
  const camOk = Math.abs(ownCam.quaternion.y - refCam.quaternion.y) <= TOL;
  const cylOk =
    cylinderGeometry().groups.length === new CylinderGeometry(ONE, ONE, ONE).groups.length;
  return !zeroNaNs && camOk && cylOk;
};

const readRegObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.wave-a.matches-stage5-review-regressions",
  owns: [
    "src/geometry/swept.ts#torusKnotGeometry",
    "src/geometry/advanced.ts#extrudeGeometry",
    "src/geometry/advanced.ts#edgeSplitGeometry",
    "src/geometry/attributes.ts#computeTangents",
    "src/geometry/mesh-helpers.ts#computeBoundingSphere",
  ],
  law: {
    statement:
      "Every discrepancy found in the Wave A Stage 5 equivalence review agrees with three@0.188.0.",
    authority: AUTHORITY,
    limits: "Enumerated regression scenario covering all Wave A CRITICAL/HIGH review findings.",
  },
  histories: {
    enumerated: [{ caseId: "all-wave-a-regressions" }],
  },
  model: () => ({ allOk: true }),
  driver: (_plan, observe) => {
    observe("frustumAndFrenet", checkFrustumAndFrenet());
    observe("geometryRegressions", checkGeometryRegressions());
    observe("guardsAndCamera", checkGuardsAndCamera());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = ["frustumAndFrenet", "geometryRegressions", "guardsAndCamera"];
    for (const key of keys) {
      const value = readRegObs(observations, key);
      if (!Predicate.isBoolean(value) || value !== expected.allOk) {
        return Option.getOrElse(
          Option.fromUndefinedOr(differs(key, key, value, expected.allOk)),
          () => pass,
        );
      }
    }
    return pass;
  },
});
