import {
  catmullRomCurve3,
  createPath,
  createShape,
  cubicBezierCurve,
  cubicBezierCurve3,
  ellipseCurve,
  lineCurve,
  lineCurve3,
  quadraticBezierCurve,
  quadraticBezierCurve3,
  splineCurve,
} from "@effect-three/math/curves";
import { Effect, Record as EffRecord, Schema } from "effect";

import { PlanePoint, SpacePoint } from "#/scene-json/index.ts";

import { readByType, readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";

type FlatCurve = ReturnType<typeof lineCurve>;

type SpaceCurve = ReturnType<typeof lineCurve3>;

type Path = ReturnType<typeof createPath>;

export type Shape = ReturnType<typeof createShape>;

const readCurve = readerOf("curve json");

/** @hime5 effect-three.io.object-json.curve.ellipse */
const EllipseSchema = Schema.Struct({
  aX: Schema.Finite,
  aY: Schema.Finite,
  xRadius: Schema.Finite,
  yRadius: Schema.Finite,
  aStartAngle: Schema.Finite,
  aEndAngle: Schema.Finite,
  aClockwise: Schema.Boolean,
  aRotation: Schema.Finite,
});

const ellipseFrom = (ellipse: typeof EllipseSchema.Type): FlatCurve =>
  ellipseCurve({
    centerX: ellipse.aX,
    centerY: ellipse.aY,
    radiusX: ellipse.xRadius,
    radiusY: ellipse.yRadius,
    startAngle: ellipse.aStartAngle,
    endAngle: ellipse.aEndAngle,
    clockwise: ellipse.aClockwise,
    rotation: ellipse.aRotation,
  });

/** @hime5 effect-three.io.object-json.curve.plane-points */
const PlanePointsSchema = Schema.Struct({ points: Schema.Array(PlanePoint) });

type CurveType = NonNullable<NonNullable<Parameters<typeof catmullRomCurve3>[1]>["curveType"]>;

/** @hime5 effect-three.io.object-json.curve.known-types */
const CURVE_TYPES: Readonly<Record<CurveType, boolean>> = {
  centripetal: true,
  chordal: true,
  catmullrom: true,
};

/** @hime5 effect-three.io.object-json.curve.rounded */
const RoundedSchema = Schema.Struct({
  points: Schema.Array(SpacePoint),
  closed: Schema.Boolean,
  curveType: Schema.Literals(EffRecord.keys(CURVE_TYPES)),
  tension: Schema.Finite,
});

const readFlatCurve = readByType("curve json", {
  LineCurve: readCurve(Schema.Struct({ v1: PlanePoint, v2: PlanePoint }), ({ v1, v2 }) =>
    lineCurve(v1, v2),
  ),
  QuadraticBezierCurve: readCurve(
    Schema.Struct({ v0: PlanePoint, v1: PlanePoint, v2: PlanePoint }),
    ({ v0, v1, v2 }) => quadraticBezierCurve(v0, v1, v2),
  ),
  CubicBezierCurve: readCurve(
    Schema.Struct({ v0: PlanePoint, v1: PlanePoint, v2: PlanePoint, v3: PlanePoint }),
    ({ v0, v1, v2, v3 }) => cubicBezierCurve(v0, v1, v2, v3),
  ),
  SplineCurve: readCurve(PlanePointsSchema, ({ points }) => splineCurve(points)),
  EllipseCurve: readCurve(EllipseSchema, ellipseFrom),
  ArcCurve: readCurve(EllipseSchema, ellipseFrom),
});

export const readSpaceCurve: JsonReader<SpaceCurve> = readByType("curve json", {
  LineCurve3: readCurve(Schema.Struct({ v1: SpacePoint, v2: SpacePoint }), ({ v1, v2 }) =>
    lineCurve3(v1, v2),
  ),
  QuadraticBezierCurve3: readCurve(
    Schema.Struct({ v0: SpacePoint, v1: SpacePoint, v2: SpacePoint }),
    ({ v0, v1, v2 }) => quadraticBezierCurve3(v0, v1, v2),
  ),
  CubicBezierCurve3: readCurve(
    Schema.Struct({ v0: SpacePoint, v1: SpacePoint, v2: SpacePoint, v3: SpacePoint }),
    ({ v0, v1, v2, v3 }) => cubicBezierCurve3(v0, v1, v2, v3),
  ),
  CatmullRomCurve3: readCurve(RoundedSchema, ({ points, closed, curveType, tension }) =>
    catmullRomCurve3(points, { closed, curveType, tension }),
  ),
});

/** @hime5 effect-three.io.object-json.curve.path */
const PathSchema = Schema.Struct({
  curves: Schema.Array(Schema.Unknown),
  autoClose: Schema.Boolean,
  currentPoint: PlanePoint,
});

/** @hime5 effect-three.io.object-json.curve.outline */
const OutlineSchema = Schema.Struct({
  uuid: Schema.String,
  holes: Schema.Array(Schema.Unknown),
});

const drawPath = Effect.fn(function* drawPath(path: Path, source: unknown) {
  const { curves, autoClose, currentPoint } = yield* readCurve(
    PathSchema,
    (fields) => fields,
  )(source);
  for (const curve of curves) {
    const drawn = yield* readFlatCurve(curve);
    path.add(drawn);
  }
  path.setAutoClose(autoClose);
  path.moveTo(currentPoint);
});

export const readShape: JsonReader<readonly [string, Shape]> = Effect.fn(
  function* readShape(source) {
    const { uuid, holes } = yield* readCurve(OutlineSchema, (fields) => fields)(source);
    const shape = createShape();
    yield* drawPath(shape, source);
    for (const hole of holes) {
      const path = createPath();
      yield* drawPath(path, hole);
      shape.addHole(path);
    }
    return [uuid, shape] as const;
  },
);
