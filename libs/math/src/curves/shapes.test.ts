import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { ShapeUtils, Vector2 as ThreeVec2 } from "three";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import { shapeArea, triangulateShape } from "./shapes.ts";

/** @hime5 effect-three.test.shapes.zero */
const ZERO = 0;

/** @hime5 effect-three.test.shapes.half */
const HALF = 0.5;

/** @hime5 effect-three.test.shapes.one */
const ONE = 1;

/** @hime5 effect-three.test.shapes.two */
const TWO = 2;

/** @hime5 effect-three.test.shapes.three */
const THREE = 3;

/** @hime5 effect-three.test.shapes.four */
const FOUR = 4;

/** @hime5 effect-three.test.shapes.five */
const FIVE = 5;

/** @hime5 effect-three.test.shapes.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.shapes.eight */
const EIGHT = 8;

/** @hime5 effect-three.test.shapes.ten */
const TEN = 10;

/** @hime5 effect-three.test.shapes.twelve */
const TWELVE = 12;

/** @hime5 effect-three.test.shapes.runs */
const RUNS = 100;

/** @hime5 effect-three.test.shapes.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.shapes.authority */
const AUTHORITY = "three@0.188.0 ShapeUtils.triangulateShape with holes";

/** @hime5 effect-three.test.shapes.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.shapes.outer-min */
const OUTER_MIN = 6;

/** @hime5 effect-three.test.shapes.outer-max */
const OUTER_MAX = 20;

/** @hime5 effect-three.test.shapes.hole-min */
const HOLE_MIN = 1;

/** @hime5 effect-three.test.shapes.hole-max */
const HOLE_MAX = 2.5;

/** @hime5 effect-three.test.shapes.offset-max */
const OFFSET_MAX = 1.5;

/** @hime5 effect-three.test.shapes.plan-arb */
const holePlanArb = record({
  halfW: double({ min: OUTER_MIN, max: OUTER_MAX, noNaN: true }),
  halfH: double({ min: OUTER_MIN, max: OUTER_MAX, noNaN: true }),
  holeHalfW: double({ min: HOLE_MIN, max: HOLE_MAX, noNaN: true }),
  holeHalfH: double({ min: HOLE_MIN, max: HOLE_MAX, noNaN: true }),
  offX: double({ min: -OFFSET_MAX, max: OFFSET_MAX, noNaN: true }),
  offY: double({ min: -OFFSET_MAX, max: OFFSET_MAX, noNaN: true }),
});

const toThreeContour = (points: readonly Vec2[]): ThreeVec2[] => {
  const out: ThreeVec2[] = [];
  for (const pt of points) {
    out.push(new ThreeVec2(pt.x, pt.y));
  }
  return out;
};

const toThreeHoles = (holes: readonly (readonly Vec2[])[]): ThreeVec2[][] => {
  const out: ThreeVec2[][] = [];
  for (const hole of holes) {
    out.push(toThreeContour(hole));
  }
  return out;
};

const trimClosed = (points: readonly Vec2[]): readonly Vec2[] => {
  const count = points.length;
  const first = points[ZERO];
  const last = points[count - ONE];
  if (
    count > TWO &&
    Predicate.isNotUndefined(first) &&
    Predicate.isNotUndefined(last) &&
    first.x === last.x &&
    first.y === last.y
  ) {
    return points.slice(ZERO, count - ONE);
  }
  return points;
};

const flattenShapeVerts = (
  contour: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
): readonly Vec2[] => {
  const all: Vec2[] = [...trimClosed(contour)];
  for (const hole of holes) {
    all.push(...trimClosed(hole));
  }
  return all;
};

const triSignedArea = (verts: readonly Vec2[], face: readonly [number, number, number]): number => {
  const [i0, i1, i2] = face;
  const p0 = verts[i0] ?? vec2();
  const p1 = verts[i1] ?? vec2();
  const p2 = verts[i2] ?? vec2();
  return ((p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x)) * HALF;
};

const sumExpectedArea = (contour: readonly Vec2[], holes: readonly (readonly Vec2[])[]): number => {
  let expectedArea = Math.abs(shapeArea(trimClosed(contour)));
  for (const hole of holes) {
    expectedArea -= Math.abs(shapeArea(trimClosed(hole)));
  }
  return expectedArea;
};

const sumPositiveTriAreas = (
  verts: readonly Vec2[],
  faces: readonly (readonly [number, number, number])[],
): number => {
  let total = ZERO;
  for (const face of faces) {
    const area = triSignedArea(verts, face);
    if (area <= ZERO) {
      return Number.NEGATIVE_INFINITY;
    }
    total += area;
  }
  return total;
};

const verifyTriangulation = (
  contour: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
): boolean => {
  const ownFaces = triangulateShape(contour, holes);
  const refFaces = ShapeUtils.triangulateShape(toThreeContour(contour), toThreeHoles(holes));
  if (ownFaces.length !== refFaces.length) {
    return false;
  }
  const ownArea = sumPositiveTriAreas(flattenShapeVerts(contour, holes), ownFaces);
  const expectedArea = sumExpectedArea(contour, holes);
  return Math.abs(ownArea - expectedArea) <= Math.max(TOL, expectedArea * TOL);
};

const checkSquareWithHole = (): boolean => {
  const outer = [vec2(ZERO, ZERO), vec2(TEN, ZERO), vec2(TEN, TEN), vec2(ZERO, TEN)];
  const hole = [vec2(THREE, THREE), vec2(THREE, SEVEN), vec2(SEVEN, SEVEN), vec2(SEVEN, THREE)];
  return verifyTriangulation(outer, [hole]);
};

const checkDuplicateEndPtsAndReversedWinding = (): boolean => {
  const outerCw = [
    vec2(ZERO, ZERO),
    vec2(ZERO, TEN),
    vec2(TEN, TEN),
    vec2(TEN, ZERO),
    vec2(ZERO, ZERO),
  ];
  const holeCcw = [
    vec2(THREE, THREE),
    vec2(SEVEN, THREE),
    vec2(SEVEN, SEVEN),
    vec2(THREE, SEVEN),
    vec2(THREE, THREE),
  ];
  return verifyTriangulation(outerCw, [holeCcw]);
};

const checkMultipleHoles = (): boolean => {
  const outer = [vec2(ZERO, ZERO), vec2(TWELVE, ZERO), vec2(TWELVE, TEN), vec2(ZERO, TEN)];
  const holeA = [vec2(ONE, TWO), vec2(ONE, EIGHT), vec2(FOUR, EIGHT), vec2(FOUR, TWO)];
  const holeB = [vec2(SEVEN, TWO), vec2(SEVEN, EIGHT), vec2(TEN, EIGHT), vec2(TEN, TWO)];
  return verifyTriangulation(outer, [holeA, holeB]);
};

const checkConcaveWithHole = (): boolean => {
  const outer = [
    vec2(ZERO, ZERO),
    vec2(TWELVE, ZERO),
    vec2(TWELVE, FIVE),
    vec2(SEVEN, FIVE),
    vec2(SEVEN, TWELVE),
    vec2(ZERO, TWELVE),
  ];
  const hole = [vec2(ONE, ONE), vec2(ONE, FOUR), vec2(FIVE, FOUR), vec2(FIVE, ONE)];
  return verifyTriangulation(outer, [hole]);
};

/** @hime5 effect-three.test.shapes.six */
const SIX = 6;

const checkTouchingHolesSlopeOrder = (): boolean => {
  const outer = [vec2(ZERO, ZERO), vec2(TEN, ZERO), vec2(TEN, TEN), vec2(ZERO, TEN)];
  const holeA = [vec2(TWO, FIVE), vec2(SIX, FOUR), vec2(FOUR, TWO)];
  const holeB = [vec2(TWO, FIVE), vec2(FIVE, EIGHT), vec2(FIVE, FIVE)];
  const faces = triangulateShape(outer, [holeA, holeB]);
  return faces.length === TEN && verifyTriangulation(outer, [holeA, holeB]);
};

const checkHoleTouchingOuterVertex = (): boolean => {
  const outer = [
    vec2(ZERO, ZERO),
    vec2(TEN, ZERO),
    vec2(TEN, TEN),
    vec2(ZERO, TEN),
    vec2(ZERO, FIVE),
  ];
  const hole = [vec2(ZERO, FIVE), vec2(FOUR, SEVEN), vec2(FOUR, THREE)];
  const faces = triangulateShape(outer, [hole]);
  let usesVert4 = false;
  for (const face of faces) {
    if (face[ZERO] === FOUR || face[ONE] === FOUR || face[TWO] === FOUR) {
      usesVert4 = true;
    }
  }
  return usesVert4 && verifyTriangulation(outer, [hole]);
};

const checkDegenerate = (): boolean =>
  triangulateShape([vec2(ZERO, ZERO), vec2(ONE, ZERO)], []).length === ZERO;

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.curves.triangulate-shape-with-holes-enumerated",
  owns: ["src/curves/shapes.ts#triangulateShape", "src/curves/earcut.ts#earcutTriangulateShape"],
  law: {
    statement:
      "triangulateShape triangulates polygons with single, multiple, concave, touching, reversed-winding, and duplicate-endpoint holes with CCW winding and area parity against three@0.188.0.",
    authority: AUTHORITY,
    limits: "Enumerated canonical and edge-case hole topologies plus degenerate guard.",
  },
  histories: {
    enumerated: [{ caseId: "hole-topologies" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("squareHole", checkSquareWithHole());
    observe("dupAndReversed", checkDuplicateEndPtsAndReversedWinding());
    observe("multiHole", checkMultipleHoles());
    observe("concaveHole", checkConcaveWithHole());
    observe("touchingHoles", checkTouchingHolesSlopeOrder());
    observe("holeOnOuterVert", checkHoleTouchingOuterVertex());
    observe("degenerate", checkDegenerate());
  },
  check: (_plan, observations, expected) => {
    const keys: readonly string[] = [
      "squareHole",
      "dupAndReversed",
      "multiHole",
      "concaveHole",
      "touchingHoles",
      "holeOnOuterVert",
      "degenerate",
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

oracleProperty({
  id: "effect-three.curves.triangulate-shape-with-holes-property",
  owns: ["src/curves/shapes.ts#triangulateShape"],
  law: {
    statement:
      "For arbitrary rectangular outer contours with interior rectangular holes, triangulateShape matches three@0.188.0 triangle count, CCW winding, and net area.",
    authority: AUTHORITY,
    limits: "Outer half-extents in [6, 20], hole half-extents in [1, 2.5], offset in [-1.5, 1.5].",
  },
  histories: {
    arbitrary: holePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ parityOk: true }),
  driver: (plan, observe) => {
    const outer = [
      vec2(-plan.halfW, -plan.halfH),
      vec2(plan.halfW, -plan.halfH),
      vec2(plan.halfW, plan.halfH),
      vec2(-plan.halfW, plan.halfH),
    ];
    const hole = [
      vec2(plan.offX - plan.holeHalfW, plan.offY - plan.holeHalfH),
      vec2(plan.offX - plan.holeHalfW, plan.offY + plan.holeHalfH),
      vec2(plan.offX + plan.holeHalfW, plan.offY + plan.holeHalfH),
      vec2(plan.offX + plan.holeHalfW, plan.offY - plan.holeHalfH),
    ];
    observe("parityOk", verifyTriangulation(outer, [hole]));
  },
  check: (_plan, observations, expected) => {
    const actual = readObs(observations, "parityOk");
    if (!Predicate.isBoolean(actual) || actual !== expected.parityOk) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("parityOk", "hole triangulation parity", actual, expected.parityOk),
        ),
        () => pass,
      );
    }
    return pass;
  },
});
