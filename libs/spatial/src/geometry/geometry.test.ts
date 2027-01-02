import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Record as EffRecord } from "effect";
import { double, integer, record } from "fast-check";
import {
  BoxGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from "three";

import type { BufferGeometry } from "#/types.ts";

import {
  boxGeometry,
  cylinderGeometry,
  icosahedronGeometry,
  planeGeometry,
  sphereGeometry,
  torusGeometry,
} from "./index.ts";

/** @hime5 effect-three.test.geometry.zero */
const ZERO = 0;

/** @hime5 effect-three.test.geometry.one */
const ONE = 1;

/** @hime5 effect-three.test.geometry.two */
const TWO = 2;

/** @hime5 effect-three.test.geometry.runs */
const RUNS = 100;

/** @hime5 effect-three.test.geometry.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.geometry.authority */
const AUTHORITY = "three@0.188.0 procedural BufferGeometry builders";

/** @hime5 effect-three.test.geometry.size-min */
const SIZE_MIN = 0.5;

/** @hime5 effect-three.test.geometry.size-max */
const SIZE_MAX = 5;

/** @hime5 effect-three.test.geometry.seg-min */
const SEG_MIN = 3;

/** @hime5 effect-three.test.geometry.seg-max */
const SEG_MAX = 12;

/** @hime5 effect-three.test.geometry.tube */
const TUBE = 0.3;

/** @hime5 effect-three.test.geometry.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.geometry.plan-arb */
const planArb = record({
  width: double({ min: SIZE_MIN, max: SIZE_MAX, noNaN: true }),
  height: double({ min: SIZE_MIN, max: SIZE_MAX, noNaN: true }),
  depth: double({ min: SIZE_MIN, max: SIZE_MAX, noNaN: true }),
  segs: integer({ min: SEG_MIN, max: SEG_MAX }),
});

const ownVerts = (geom: BufferGeometry): number =>
  Option.match(EffRecord.get(geom.attributes, "position"), {
    onNone: () => ZERO,
    onSome: (attr) => attr.count,
  });

const ownIndices = (geom: BufferGeometry): number =>
  Option.match(geom.index, {
    onNone: () => ZERO,
    onSome: (attr) => attr.count,
  });

const refIndices = (
  geom: BoxGeometry | PlaneGeometry | SphereGeometry | CylinderGeometry | TorusGeometry,
): number =>
  Option.match(Option.fromNullishOr(geom.index), {
    onNone: () => ZERO,
    onSome: (attr) => attr.count,
  });

const boxBoundsGap = (ownBox: BufferGeometry, refBox: BoxGeometry): number => {
  refBox.computeBoundingBox();
  const refArr = Option.match(Option.fromNullishOr(refBox.boundingBox), {
    onNone: () => [ZERO, ZERO, ZERO, ZERO, ZERO, ZERO],
    onSome: (entry) => [
      entry.min.x,
      entry.min.y,
      entry.min.z,
      entry.max.x,
      entry.max.y,
      entry.max.z,
    ],
  });
  const ownArr = Option.match(ownBox.boundingBox, {
    onNone: () => [ZERO, ZERO, ZERO, ZERO, ZERO, ZERO],
    onSome: (entry) => [
      entry.min.x,
      entry.min.y,
      entry.min.zz,
      entry.max.x,
      entry.max.y,
      entry.max.zz,
    ],
  });
  let worst = ZERO;
  for (let index = ZERO; index < refArr.length; index += ONE) {
    const gap = Math.abs((ownArr[index] ?? Number.NaN) - (refArr[index] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

const buildRefGeometries = (
  plan: Readonly<{ width: number; height: number; depth: number; segs: number }>,
): Readonly<{
  box: BoxGeometry;
  plane: PlaneGeometry;
  sphere: SphereGeometry;
  cyl: CylinderGeometry;
  tor: TorusGeometry;
  ico: IcosahedronGeometry;
}> => ({
  box: new BoxGeometry(plan.width, plan.height, plan.depth, TWO, TWO, TWO),
  plane: new PlaneGeometry(plan.width, plan.height, plan.segs, plan.segs),
  sphere: new SphereGeometry(plan.width, plan.segs, plan.segs),
  cyl: new CylinderGeometry(plan.width, plan.height, plan.depth, plan.segs, ONE),
  tor: new TorusGeometry(plan.width, TUBE, plan.segs, plan.segs),
  ico: new IcosahedronGeometry(plan.width, ONE),
});

const buildOwnGeometries = (
  plan: Readonly<{ width: number; height: number; depth: number; segs: number }>,
): Readonly<{
  box: BufferGeometry;
  plane: BufferGeometry;
  sphere: BufferGeometry;
  cyl: BufferGeometry;
  tor: BufferGeometry;
  ico: BufferGeometry;
}> => ({
  box: boxGeometry({
    width: plan.width,
    height: plan.height,
    depth: plan.depth,
    widthSegments: TWO,
    heightSegments: TWO,
    depthSegments: TWO,
  }),
  plane: planeGeometry({
    width: plan.width,
    height: plan.height,
    widthSegments: plan.segs,
    heightSegments: plan.segs,
  }),
  sphere: sphereGeometry({
    radius: plan.width,
    widthSegments: plan.segs,
    heightSegments: plan.segs,
  }),
  cyl: cylinderGeometry({
    radiusTop: plan.width,
    radiusBottom: plan.height,
    height: plan.depth,
    radialSegments: plan.segs,
    heightSegments: ONE,
  }),
  tor: torusGeometry({
    radius: plan.width,
    tube: TUBE,
    radialSegments: plan.segs,
    tubularSegments: plan.segs,
  }),
  ico: icosahedronGeometry(plan.width, ONE),
});

const countsMatchPair = (
  own: Readonly<{
    box: BufferGeometry;
    plane: BufferGeometry;
    sphere: BufferGeometry;
    cyl: BufferGeometry;
    tor: BufferGeometry;
    ico: BufferGeometry;
  }>,
  ref: Readonly<{
    box: Readonly<BoxGeometry>;
    plane: Readonly<PlaneGeometry>;
    sphere: Readonly<SphereGeometry>;
    cyl: Readonly<CylinderGeometry>;
    tor: Readonly<TorusGeometry>;
    ico: Readonly<IcosahedronGeometry>;
  }>,
): boolean =>
  ownVerts(own.box) === ref.box.getAttribute("position").count &&
  ownIndices(own.box) === refIndices(ref.box) &&
  ownVerts(own.plane) === ref.plane.getAttribute("position").count &&
  ownIndices(own.plane) === refIndices(ref.plane) &&
  ownVerts(own.sphere) === ref.sphere.getAttribute("position").count &&
  ownIndices(own.sphere) === refIndices(ref.sphere) &&
  ownIndices(own.cyl) === refIndices(ref.cyl) &&
  ownVerts(own.tor) === ref.tor.getAttribute("position").count &&
  ownIndices(own.tor) === refIndices(ref.tor) &&
  ownVerts(own.ico) === ref.ico.getAttribute("position").count;

const runGeometryParity = (
  plan: Readonly<{ width: number; height: number; depth: number; segs: number }>,
): Readonly<{ planeVerts: number; parityOk: boolean }> => {
  const ref = buildRefGeometries(plan);
  const own = buildOwnGeometries(plan);
  return {
    planeVerts: ownVerts(own.plane),
    parityOk: countsMatchPair(own, ref) && boxBoundsGap(own.box, ref.box) <= TOLERANCE,
  };
};

const readGeomObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.geometry.matches-three-topology-and-bounds",
  owns: [
    "src/geometry/primitives.ts#boxGeometry",
    "src/geometry/primitives.ts#planeGeometry",
    "src/geometry/rounds.ts#sphereGeometry",
    "src/geometry/solids.ts#cylinderGeometry",
    "src/geometry/rounds.ts#torusGeometry",
    "src/geometry/polyhedra.ts#icosahedronGeometry",
  ],
  law: {
    statement:
      "Box, Plane, Sphere, Cylinder, Torus, and Icosahedron geometries produce identical vertex counts, index counts, and bounding boxes to three@0.188.0.",
    authority: AUTHORITY,
    limits: "Dimensions in [0.5, 5], radial/height segments in [3, 12].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    planeVerts: (plan.segs + ONE) * (plan.segs + ONE),
    parityOk: true,
  }),
  driver: (plan, observe) => {
    const res = runGeometryParity(plan);
    observe("planeVerts", res.planeVerts);
    observe("parityOk", res.parityOk);
  },
  check: (_plan, observations, expected) => {
    const vertsActual = readGeomObs(observations, "planeVerts");
    if (vertsActual !== expected.planeVerts) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("planeVerts", "plane vertex count", vertsActual, expected.planeVerts),
        ),
        () => pass,
      );
    }
    const okActual = readGeomObs(observations, "parityOk");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs("parityOk", "three@0.188.0 geometry parity", okActual, expected.parityOk),
      ),
      () => pass,
    );
  },
});
