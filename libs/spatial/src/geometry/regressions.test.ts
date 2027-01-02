import { createShape, spatialCurve } from "@effect-three/math/curves";
import {
  frustumFromProjection,
  mat4LookAt,
  perspectiveWebGpu,
  vec2,
  vec3,
} from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";
import {
  CatmullRomCurve3,
  CylinderGeometry,
  Frustum as ThreeFrustum,
  Matrix4 as ThreeMatrix4,
  SphereGeometry,
  TorusKnotGeometry,
  Vector3 as ThreeVec3,
  WebGPUCoordinateSystem,
} from "three";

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

/** @hime5 effect-three.test.regressions.column-y-row-y */
const COLUMN_Y_ROW_Y = 5;

/** @hime5 effect-three.test.regressions.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.regressions.sample-table */
const SAMPLE = { n3: 3, n5: 5, n6: 6 } as const;

/** @hime5 effect-three.test.regressions.step */
const STEP = 1;

/** @hime5 effect-three.test.regressions.twice */
const TWICE = 2;

/** @hime5 effect-three.test.regressions.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.regressions.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.regressions.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.regressions.z-offset */
const Z_OFFSET = 2;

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
  for (let index = 0; index < values.length; index += STEP) {
    if (Number.isNaN(values[index] ?? NOTHING)) {
      return true;
    }
  }
  return false;
};

const triVertex = (
  pos: NumericTypedArray,
  idx: number,
): Readonly<{ ax: number; ay: number; az: number }> => ({
  ax: pos[idx] ?? NOTHING,
  ay: pos[idx + Y_OFFSET] ?? NOTHING,
  az: pos[idx + Z_OFFSET] ?? NOTHING,
});

const triVolume = (pos: NumericTypedArray, indices: readonly [number, number, number]): number => {
  const first = triVertex(pos, indices[X_OFFSET]);
  const second = triVertex(pos, indices[Y_OFFSET]);
  const third = triVertex(pos, indices[Z_OFFSET]);
  return (
    first.ax * (second.ay * third.az - second.az * third.ay) +
    first.ay * (second.az * third.ax - second.ax * third.az) +
    first.az * (second.ax * third.ay - second.ay * third.ax)
  );
};

const triIndexAt = (array: ArrayLike<number>, offset: number): number =>
  (array[offset] ?? NOTHING) * SAMPLE.n3;

const cornerOrderOf = ({ index }: BufferGeometry, count: number): ArrayLike<number> =>
  Option.match(index, {
    onNone: () => EffArray.makeBy(count, (corner) => corner),
    onSome: ({ array }) => array,
  });

const signedVolumeOf = (geom: BufferGeometry): number => {
  const posOpt = EffRecord.get(geom.attributes, "position");
  if (Option.isNone(posOpt)) {
    return NOTHING;
  }
  const order = cornerOrderOf(geom, posOpt.value.count);
  const tris = Math.floor(order.length / SAMPLE.n3);
  let sum = 0;
  for (let tri = 0; tri < tris; tri += STEP) {
    const base = tri * SAMPLE.n3;
    sum += triVolume(posOpt.value.array, [
      triIndexAt(order, base),
      triIndexAt(order, base + STEP),
      triIndexAt(order, base + Z_OFFSET),
    ]);
  }
  return sum / SAMPLE.n6;
};

const attrOf = (geom: BufferGeometry, key: string): ArrayLike<number> =>
  Option.match(EffRecord.get(geom.attributes, key), {
    onNone: () => [],
    onSome: (attr) => attr.array,
  });

const checkFrustumNear = (): boolean => {
  const gpuRef = new ThreeMatrix4().makePerspective(
    -WHOLE,
    WHOLE,
    WHOLE,
    -WHOLE,
    NEAR,
    FAR,
    WebGPUCoordinateSystem,
  );
  const refFrustum = new ThreeFrustum().setFromProjectionMatrix(gpuRef, WebGPUCoordinateSystem);
  const ownFrustum = frustumFromProjection(
    perspectiveWebGpu(-WHOLE, WHOLE, WHOLE, -WHOLE, NEAR, FAR),
    "webgpu-zero-to-one",
  );
  const refConst = Option.match(Option.fromUndefinedOr(refFrustum.planes[COLUMN_Y_ROW_Y]), {
    onNone: () => NOTHING,
    onSome: (plane) => plane.constant,
  });
  return Math.abs(ownFrustum[COLUMN_Y_ROW_Y].constant - refConst) <= TOL;
};

const checkLookAtAndFrenet = (): boolean => {
  const lookRef = new ThreeMatrix4().lookAt(
    new ThreeVec3(NOTHING, SAMPLE.n5, NOTHING),
    new ThreeVec3(NOTHING, NOTHING, NOTHING),
    new ThreeVec3(NOTHING, WHOLE, NOTHING),
  );
  const lookOwn = mat4LookAt(
    vec3(NOTHING, SAMPLE.n5, NOTHING),
    vec3(NOTHING, NOTHING, NOTHING),
    vec3(NOTHING, WHOLE, NOTHING),
  );
  const lookOk = Math.abs(lookOwn[X_OFFSET] - lookRef.elements[X_OFFSET]) <= TOL;
  const circle = new CatmullRomCurve3(
    [
      new ThreeVec3(WHOLE, NOTHING, NOTHING),
      new ThreeVec3(NOTHING, WHOLE, NOTHING),
      new ThreeVec3(-WHOLE, NOTHING, NOTHING),
      new ThreeVec3(NOTHING, -WHOLE, NOTHING),
    ],
    true,
  );
  const refFrenet = circle.computeFrenetFrames(SEGS, true);
  const ownFrenet = spatialCurve((param) =>
    vec3(Math.cos(param * Math.PI * TWICE), Math.sin(param * Math.PI * TWICE), NOTHING),
  ).computeFrenetFrames(SEGS, true);
  const ownZ = Option.match(Option.fromUndefinedOr(ownFrenet.normals[X_OFFSET]), {
    onNone: () => NOTHING,
    onSome: (item) => item.zz,
  });
  const refZ = Option.match(Option.fromUndefinedOr(refFrenet.normals[X_OFFSET]), {
    onNone: () => NOTHING,
    onSome: (item) => item.z,
  });
  return lookOk && Math.sign(ownZ) === Math.sign(refZ);
};

const checkFrustumAndFrenet = (): boolean => checkFrustumNear() && checkLookAtAndFrenet();

const checkKnotAndSphere = (): boolean => {
  const refKnot = new TorusKnotGeometry();
  refKnot.computeBoundingBox();
  const knotMaxY = Option.match(torusKnotGeometry().boundingBox, {
    onNone: () => NOTHING,
    onSome: (box) => box.max.y,
  });
  const refKnotMaxY = Option.match(Option.fromNullishOr(refKnot.boundingBox), {
    onNone: () => NOTHING,
    onSome: (box) => box.max.y,
  });
  const refSphere = new SphereGeometry(WHOLE, SEGS, SEGS);
  refSphere.computeBoundingSphere();
  const refSphereRadius = Option.match(Option.fromNullishOr(refSphere.boundingSphere), {
    onNone: () => NOTHING,
    onSome: (sphere) => sphere.radius,
  });
  const ownRadius = computeBoundingSphere(
    sphereGeometry({ radius: 1, widthSegments: SEGS, heightSegments: SEGS }),
  ).radius;
  return (
    Math.abs(knotMaxY - refKnotMaxY) <= KNOT_TOL && Math.abs(ownRadius - refSphereRadius) <= TOL
  );
};

const positionCount = (geom: BufferGeometry): number =>
  Option.match(EffRecord.get(geom.attributes, "position"), {
    onNone: () => NOTHING,
    onSome: (attr) => attr.count,
  });

const checkSplitAndTangents = (): boolean => {
  const box = boxGeometry();
  const smooth = edgeSplitGeometry(box, Math.PI);
  const sharp = edgeSplitGeometry(box, NOTHING);
  const tangentBox = computeTangents(box);
  const tanArr = attrOf(tangentBox, "tangent");
  const normArr = attrOf(tangentBox, "normal");
  const dotNT =
    (tanArr[X_OFFSET] ?? NOTHING) * (normArr[X_OFFSET] ?? NOTHING) +
    (tanArr[Y_OFFSET] ?? NOTHING) * (normArr[Y_OFFSET] ?? NOTHING) +
    (tanArr[Z_OFFSET] ?? NOTHING) * (normArr[Z_OFFSET] ?? NOTHING);
  return positionCount(smooth) <= positionCount(sharp) && Math.abs(dotNT) <= TOL;
};

const checkGeometryRegressions = (): boolean => {
  const cwExtrude = extrudeGeometry(
    createShape([
      vec2(NOTHING, NOTHING),
      vec2(NOTHING, WHOLE),
      vec2(WHOLE, WHOLE),
      vec2(WHOLE, NOTHING),
    ]),
    { bevelEnabled: false },
  );
  return checkKnotAndSphere() && signedVolumeOf(cwExtrude) > NOTHING && checkSplitAndTangents();
};

const checkGuardsAndCylinder = (): boolean => {
  const zeroNaNs =
    hasNaN(attrOf(circleGeometry({ radius: 0 }), "uv")) ||
    hasNaN(attrOf(ringGeometry({ innerRadius: 0, outerRadius: 0 }), "uv")) ||
    hasNaN(attrOf(cylinderGeometry({ radiusTop: 1, radiusBottom: 1, height: 0 }), "normal"));
  const cylOk =
    cylinderGeometry().groups.length === new CylinderGeometry(WHOLE, WHOLE, WHOLE).groups.length;
  return !zeroNaNs && cylOk;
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
    "src/geometry/sweeps.ts#torusKnotGeometry",
    "src/geometry/extrude.ts#extrudeGeometry",
    "src/geometry/rework/edge-split.ts#edgeSplitGeometry",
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
    observe("guardsAndCamera", checkGuardsAndCylinder());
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
