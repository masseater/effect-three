import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { ShapeUtils, Vector2 as ThreeVec2 } from "three";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import { shapeArea, triangulateShape } from "./index.ts";

/** @hime5 effect-three.test.shapes.last-offset */
const LAST_OFFSET = 1;

/** @hime5 effect-three.test.shapes.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.shapes.no-items */
const NO_ITEMS = 0;

/** @hime5 effect-three.test.shapes.sample-table */
const SAMPLE = {
  half: 0.5,
  n2: 2,
  n3: 3,
  n4: 4,
  n5: 5,
  n6: 6,
  n7: 7,
  n8: 8,
  n10: 10,
  n12: 12,
} as const;

/** @hime5 effect-three.test.shapes.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.shapes.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.shapes.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.shapes.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.test.shapes.runs */
const RUNS = 100;

/** @hime5 effect-three.test.shapes.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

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
  const first = points[X_OFFSET];
  const last = points[count - LAST_OFFSET];
  if (
    count > SAMPLE.n2 &&
    Predicate.isNotUndefined(first) &&
    Predicate.isNotUndefined(last) &&
    first.x === last.x &&
    first.y === last.y
  ) {
    return points.slice(NOTHING, count - LAST_OFFSET);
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
  return ((p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x)) * SAMPLE.half;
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
  let total = 0;
  for (const face of faces) {
    const area = triSignedArea(verts, face);
    if (area <= NOTHING) {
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
  const outer = [
    vec2(NOTHING, NOTHING),
    vec2(SAMPLE.n10, NOTHING),
    vec2(SAMPLE.n10, SAMPLE.n10),
    vec2(NOTHING, SAMPLE.n10),
  ];
  const hole = [
    vec2(SAMPLE.n3, SAMPLE.n3),
    vec2(SAMPLE.n3, SAMPLE.n7),
    vec2(SAMPLE.n7, SAMPLE.n7),
    vec2(SAMPLE.n7, SAMPLE.n3),
  ];
  return verifyTriangulation(outer, [hole]);
};

const checkDuplicateEndPtsAndReversedWinding = (): boolean => {
  const outerCw = [
    vec2(NOTHING, NOTHING),
    vec2(NOTHING, SAMPLE.n10),
    vec2(SAMPLE.n10, SAMPLE.n10),
    vec2(SAMPLE.n10, NOTHING),
    vec2(NOTHING, NOTHING),
  ];
  const holeCcw = [
    vec2(SAMPLE.n3, SAMPLE.n3),
    vec2(SAMPLE.n7, SAMPLE.n3),
    vec2(SAMPLE.n7, SAMPLE.n7),
    vec2(SAMPLE.n3, SAMPLE.n7),
    vec2(SAMPLE.n3, SAMPLE.n3),
  ];
  return verifyTriangulation(outerCw, [holeCcw]);
};

const checkMultipleHoles = (): boolean => {
  const outer = [
    vec2(NOTHING, NOTHING),
    vec2(SAMPLE.n12, NOTHING),
    vec2(SAMPLE.n12, SAMPLE.n10),
    vec2(NOTHING, SAMPLE.n10),
  ];
  const holeA = [
    vec2(WHOLE, SAMPLE.n2),
    vec2(WHOLE, SAMPLE.n8),
    vec2(SAMPLE.n4, SAMPLE.n8),
    vec2(SAMPLE.n4, SAMPLE.n2),
  ];
  const holeB = [
    vec2(SAMPLE.n7, SAMPLE.n2),
    vec2(SAMPLE.n7, SAMPLE.n8),
    vec2(SAMPLE.n10, SAMPLE.n8),
    vec2(SAMPLE.n10, SAMPLE.n2),
  ];
  return verifyTriangulation(outer, [holeA, holeB]);
};

const checkConcaveWithHole = (): boolean => {
  const outer = [
    vec2(NOTHING, NOTHING),
    vec2(SAMPLE.n12, NOTHING),
    vec2(SAMPLE.n12, SAMPLE.n5),
    vec2(SAMPLE.n7, SAMPLE.n5),
    vec2(SAMPLE.n7, SAMPLE.n12),
    vec2(NOTHING, SAMPLE.n12),
  ];
  const hole = [
    vec2(WHOLE, WHOLE),
    vec2(WHOLE, SAMPLE.n4),
    vec2(SAMPLE.n5, SAMPLE.n4),
    vec2(SAMPLE.n5, WHOLE),
  ];
  return verifyTriangulation(outer, [hole]);
};

const checkTouchingHolesSlopeOrder = (): boolean => {
  const outer = [
    vec2(NOTHING, NOTHING),
    vec2(SAMPLE.n10, NOTHING),
    vec2(SAMPLE.n10, SAMPLE.n10),
    vec2(NOTHING, SAMPLE.n10),
  ];
  const holeA = [
    vec2(SAMPLE.n2, SAMPLE.n5),
    vec2(SAMPLE.n6, SAMPLE.n4),
    vec2(SAMPLE.n4, SAMPLE.n2),
  ];
  const holeB = [
    vec2(SAMPLE.n2, SAMPLE.n5),
    vec2(SAMPLE.n5, SAMPLE.n8),
    vec2(SAMPLE.n5, SAMPLE.n5),
  ];
  const faces = triangulateShape(outer, [holeA, holeB]);
  return faces.length === SAMPLE.n10 && verifyTriangulation(outer, [holeA, holeB]);
};

const checkHoleTouchingOuterVertex = (): boolean => {
  const outer = [
    vec2(NOTHING, NOTHING),
    vec2(SAMPLE.n10, NOTHING),
    vec2(SAMPLE.n10, SAMPLE.n10),
    vec2(NOTHING, SAMPLE.n10),
    vec2(NOTHING, SAMPLE.n5),
  ];
  const hole = [vec2(NOTHING, SAMPLE.n5), vec2(SAMPLE.n4, SAMPLE.n7), vec2(SAMPLE.n4, SAMPLE.n3)];
  const faces = triangulateShape(outer, [hole]);
  let usesVert4 = false;
  for (const face of faces) {
    if (
      face[X_OFFSET] === SAMPLE.n4 ||
      face[Y_OFFSET] === SAMPLE.n4 ||
      face[Z_OFFSET] === SAMPLE.n4
    ) {
      usesVert4 = true;
    }
  }
  return usesVert4 && verifyTriangulation(outer, [hole]);
};

const checkDegenerate = (): boolean =>
  triangulateShape([vec2(NOTHING, NOTHING), vec2(WHOLE, NOTHING)], []).length === NO_ITEMS;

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
