import {
  boxGeometry,
  capsuleGeometry,
  circleGeometry,
  coneGeometry,
  createBufferGeometryHandle,
  cylinderGeometry,
  dodecahedronGeometry,
  extrudeGeometry,
  icosahedronGeometry,
  latheGeometry,
  octahedronGeometry,
  parseGeometryJson,
  planeGeometry,
  polyhedronGeometry,
  ringGeometry,
  shapeGeometry,
  sphereGeometry,
  tetrahedronGeometry,
  torusGeometry,
  torusKnotGeometry,
  tubeGeometry,
} from "@effect-three/spatial/geometry";
import { Array as EffArray, Effect, Option, Record as EffRecord, Schema, pipe } from "effect";

import { readSpaceCurve } from "./curve-json.ts";
import type { Shape } from "./curve-json.ts";
import { jsonIssue, readByType, readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";

type Descriptor = ReturnType<typeof boxGeometry>;

/** @hime5 effect-three.io.object-json.geometry.handle */
export type Geometry = ReturnType<typeof createBufferGeometryHandle>;

/** @hime5 effect-three.io.object-json.geometry.shapes */
export type NamedShapes = Readonly<Record<string, Shape>>;

/** @hime5 effect-three.io.object-json.geometry.format */
const FORMAT = "geometry json";

/** @hime5 effect-three.io.object-json.geometry.amount */
const Amount = Schema.optionalKey(Schema.Finite);

/** @hime5 effect-three.io.object-json.geometry.switch */
const Switch = Schema.optionalKey(Schema.Boolean);

const readSolid = readerOf(FORMAT);

/** @hime5 effect-three.io.object-json.geometry.ball */
const BallSchema = Schema.Struct({ radius: Amount, detail: Amount });

/** @hime5 effect-three.io.object-json.geometry.turned */
const TURNED = {
  height: Amount,
  radialSegments: Amount,
  heightSegments: Amount,
  openEnded: Switch,
  thetaStart: Amount,
  thetaLength: Amount,
};

/** @hime5 effect-three.io.object-json.geometry.lathe */
const LatheSchema = Schema.Struct({
  points: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).pipe(Schema.Array),
  segments: Amount,
  phiStart: Amount,
  phiLength: Amount,
});

/** @hime5 effect-three.io.object-json.geometry.solids */
const SOLIDS: Readonly<Record<string, JsonReader<Descriptor>>> = {
  BoxGeometry: readSolid(
    Schema.Struct({
      width: Amount,
      height: Amount,
      depth: Amount,
      widthSegments: Amount,
      heightSegments: Amount,
      depthSegments: Amount,
    }),
    boxGeometry,
  ),
  CapsuleGeometry: readSolid(
    Schema.Struct({
      radius: Amount,
      height: Amount,
      capSegments: Amount,
      radialSegments: Amount,
      heightSegments: Amount,
    }),
    capsuleGeometry,
  ),
  CircleGeometry: readSolid(
    Schema.Struct({ radius: Amount, segments: Amount, thetaStart: Amount, thetaLength: Amount }),
    circleGeometry,
  ),
  ConeGeometry: readSolid(Schema.Struct({ ...TURNED, radius: Amount }), coneGeometry),
  CylinderGeometry: readSolid(
    Schema.Struct({ ...TURNED, radiusTop: Amount, radiusBottom: Amount }),
    cylinderGeometry,
  ),
  PlaneGeometry: readSolid(
    Schema.Struct({
      width: Amount,
      height: Amount,
      widthSegments: Amount,
      heightSegments: Amount,
    }),
    planeGeometry,
  ),
  RingGeometry: readSolid(
    Schema.Struct({
      innerRadius: Amount,
      outerRadius: Amount,
      thetaSegments: Amount,
      phiSegments: Amount,
      thetaStart: Amount,
      thetaLength: Amount,
    }),
    ringGeometry,
  ),
  SphereGeometry: readSolid(
    Schema.Struct({
      radius: Amount,
      widthSegments: Amount,
      heightSegments: Amount,
      phiStart: Amount,
      phiLength: Amount,
      thetaStart: Amount,
      thetaLength: Amount,
    }),
    sphereGeometry,
  ),
  TorusGeometry: readSolid(
    Schema.Struct({
      radius: Amount,
      tube: Amount,
      radialSegments: Amount,
      tubularSegments: Amount,
      arc: Amount,
      thetaStart: Amount,
      thetaLength: Amount,
    }),
    torusGeometry,
  ),
  TorusKnotGeometry: readSolid(
    Schema.Struct({
      radius: Amount,
      tube: Amount,
      tubularSegments: Amount,
      radialSegments: Amount,
      windP: Amount,
      windQ: Amount,
    }).pipe(Schema.encodeKeys({ windP: "p", windQ: "q" })),
    torusKnotGeometry,
  ),
  TetrahedronGeometry: readSolid(BallSchema, ({ radius, detail }) =>
    tetrahedronGeometry(radius, detail),
  ),
  OctahedronGeometry: readSolid(BallSchema, ({ radius, detail }) =>
    octahedronGeometry(radius, detail),
  ),
  IcosahedronGeometry: readSolid(BallSchema, ({ radius, detail }) =>
    icosahedronGeometry(radius, detail),
  ),
  DodecahedronGeometry: readSolid(BallSchema, ({ radius, detail }) =>
    dodecahedronGeometry(radius, detail),
  ),
  PolyhedronGeometry: readSolid(
    Schema.Struct({
      vertices: Schema.Array(Schema.Finite),
      indices: Schema.Array(Schema.Finite),
      radius: Amount,
      detail: Amount,
    }),
    ({ vertices, indices, ...size }) => polyhedronGeometry(vertices, indices, size),
  ),
  LatheGeometry: readSolid(LatheSchema, ({ points, ...turn }) => latheGeometry(points, turn)),
};

/** @hime5 effect-three.io.object-json.geometry.tube */
const TubeSchema = Schema.Struct({
  path: Schema.Unknown,
  tubularSegments: Amount,
  radius: Amount,
  radialSegments: Amount,
  closed: Switch,
});

const readTube: JsonReader<Descriptor> = Effect.fn(function* readTube(source) {
  const { path, ...options } = yield* readSolid(TubeSchema, (fields) => fields)(source);
  const curve = yield* readSpaceCurve(path);
  return tubeGeometry(curve, options);
});

const findShapes = (ids: readonly string[], shapes: NamedShapes): readonly Shape[] =>
  pipe(
    ids,
    EffArray.flatMap((id) => Option.toArray(EffRecord.get(shapes, id))),
  );

/** @hime5 effect-three.io.object-json.geometry.flat */
const FlatSchema = Schema.Struct({
  shapes: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  curveSegments: Amount,
});

/** @hime5 effect-three.io.object-json.geometry.extruded */
const ExtrudedSchema = Schema.Struct({
  shapes: Schema.Array(Schema.String),
  options: Schema.Struct({
    curveSegments: Amount,
    steps: Amount,
    depth: Amount,
    bevelEnabled: Switch,
    bevelThickness: Amount,
    bevelSize: Amount,
    bevelOffset: Amount,
    bevelSegments: Amount,
    extrudePath: Schema.optionalKey(Schema.Unknown),
  }),
});

const readFlat = (shapes: NamedShapes): JsonReader<Descriptor> =>
  readSolid(FlatSchema, (flat) =>
    shapeGeometry(findShapes(EffArray.ensure(flat.shapes), shapes), flat.curveSegments),
  );

const readExtruded = (shapes: NamedShapes): JsonReader<Descriptor> =>
  Effect.fn(function* extrudeOutlines(source) {
    const extruded = yield* readSolid(ExtrudedSchema, (fields) => fields)(source);
    const { extrudePath, ...options } = extruded.options;
    const outlines = findShapes(extruded.shapes, shapes);
    if (!("extrudePath" in extruded.options)) {
      return extrudeGeometry(outlines, options);
    }
    const path = yield* readSpaceCurve(extrudePath);
    return extrudeGeometry(outlines, { ...options, extrudePath: path });
  });

const readStored: JsonReader<Geometry> = (source) =>
  parseGeometryJson(source).pipe(
    Effect.mapError(({ reason }) => jsonIssue(FORMAT)({ message: reason })),
  );

/** @hime5 effect-three.io.object-json.geometry.heading */
const GeometryHeadingSchema = Schema.Struct({
  uuid: Schema.String,
  name: Schema.optionalKey(Schema.String),
  userData: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optionalKey),
});

const asHandle =
  (read: JsonReader<Descriptor>): JsonReader<Geometry> =>
  (source) =>
    read(source).pipe(Effect.map((descriptor) => createBufferGeometryHandle(descriptor)));

export const readGeometry = (shapes: NamedShapes): JsonReader<Geometry> =>
  Effect.fn(function* readNamedGeometry(source) {
    const heading = yield* readSolid(GeometryHeadingSchema, (fields) => fields)(source);
    const geometry = yield* readByType(FORMAT, {
      ...EffRecord.map(asHandle)(SOLIDS),
      TubeGeometry: asHandle(readTube),
      ShapeGeometry: asHandle(readFlat(shapes)),
      ExtrudeGeometry: asHandle(readExtruded(shapes)),
      BufferGeometry: readStored,
      InstancedBufferGeometry: readStored,
    })(source);
    return Object.assign(geometry, heading);
  });
