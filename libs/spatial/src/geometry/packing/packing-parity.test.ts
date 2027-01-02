import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, integer, record, tuple } from "fast-check";
import { BufferAttribute, BufferGeometry as UpstreamGeometry, SphereGeometry } from "three";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { WireframeGeometry2 } from "three/addons/lines/WireframeGeometry2.js";
import {
  compressNormals as upstreamNormals,
  compressPositions as upstreamPositions,
  compressUvs as upstreamUvs,
} from "three/addons/utils/GeometryCompressionUtils.js";

import {
  bufferAttribute,
  bufferGeometry,
  compressNormals,
  compressPositions,
  compressUvs,
  lineGeometry,
  lineSegmentsGeometry,
  sphereGeometry,
  wireframeLineGeometry,
} from "#/geometry/index.ts";
import type { BufferGeometry as OwnGeometry } from "#/types.ts";

/** @hime5 effect-three.test.packing-parity.plan */
const PLAN = { tolerance: 2e-5, runs: 60, step: 64, axes: 3, pair: 2, radius: 1 } as const;

/** @hime5 effect-three.test.packing-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.packing-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.packing-parity.coordinate */
const coordinateArb = integer({ min: -128, max: 128 });

/** @hime5 effect-three.test.packing-parity.case */
const caseArb = record({
  points: array(
    tuple(coordinateArb, coordinateArb, coordinateArb, coordinateArb, coordinateArb, coordinateArb),
    { minLength: 1, maxLength: 12 },
  ),
  round: integer({ min: 3, max: 9 }),
  rows: integer({ min: 2, max: 6 }),
});

/** @hime5 effect-three.test.packing-parity.plan-shape */
interface PackingCase {
  readonly points: readonly (readonly number[])[];
  readonly round: number;
  readonly rows: number;
}

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

const numbersOf = (
  attribute: BufferAttribute | Readonly<{ array: ArrayLike<number> }>,
): readonly number[] => EffArray.fromIterable(Float64Array.from(attribute.array));

const componentsOf = (geometry: UpstreamGeometry, name: string): readonly number[] => {
  const attribute = geometry.getAttribute(name);
  return EffArray.makeBy(attribute.count * attribute.itemSize, (at) =>
    attribute.getComponent(Math.floor(at / attribute.itemSize), at % attribute.itemSize),
  );
};

const matchesWide = (own: OwnGeometry, upstream: UpstreamGeometry): boolean => {
  const sphere = Option.fromNullOr(upstream.boundingSphere);
  return (
    pipe(
      EffArray.union(EffRecord.keys(own.attributes), EffRecord.keys(upstream.attributes)),
      EffArray.every((name) =>
        Option.exists(EffRecord.get(own.attributes, name), (mine) =>
          isClose(numbersOf(mine), componentsOf(upstream, name)),
        ),
      ),
    ) &&
    Option.exists(own.index, (index) =>
      Option.exists(Option.fromNullOr(upstream.index), (other) =>
        isClose(numbersOf(index), numbersOf(other)),
      ),
    ) &&
    Option.exists(own.boundingSphere, ({ center, radius }) =>
      Option.exists(sphere, (other) =>
        isClose([center.x, center.y, center.zz, radius], [...other.center, other.radius]),
      ),
    )
  );
};

const matchesPacked = (own: OwnGeometry, upstream: UpstreamGeometry, name: string): boolean =>
  Option.exists(
    EffRecord.get(own.attributes, name),
    (mine) =>
      mine.normalized === upstream.getAttribute(name).normalized &&
      mine.itemSize === upstream.getAttribute(name).itemSize &&
      isClose(numbersOf(mine), numbersOf(upstream.getAttribute(name))),
  );

/** @hime5 spatial.geometry.packing.packing-parity-test.packings */
const packings = Object.freeze([
  { own: "angles", upstream: "ANGLES" },
  { own: "bytes", upstream: "DEFAULT" },
  { own: "octahedral-8", upstream: "OCT1Byte" },
  { own: "octahedral-16", upstream: "OCT2Byte" },
] as const);

const comparePacked = ({ round, rows }: PackingCase): Readonly<Record<string, boolean>> => {
  const make = (): UpstreamGeometry => new SphereGeometry(PLAN.radius, round, rows);
  const normals = numbersOf(make().getAttribute("normal"));
  const own = bufferGeometry({
    normal: bufferAttribute(new Float32Array(normals), PLAN.axes),
  });
  return EffRecord.fromEntries(
    EffArray.map((packing: (typeof packings)[number]): readonly [string, boolean] => {
      const upstream = make();
      upstreamNormals(upstream, packing.upstream);
      return [packing.own, matchesPacked(compressNormals(own, packing.own), upstream, "normal")];
    })(packings),
  );
};

const comparePositions = ({
  points,
  round,
  rows,
}: PackingCase): Readonly<Record<string, boolean>> => {
  const values = EffArray.map((value: number) => value / PLAN.step)(points.flat());
  const pairs = new Float32Array(values);
  const upstream = new UpstreamGeometry()
    .setAttribute("position", new BufferAttribute(new Float32Array(pairs), PLAN.axes))
    .setAttribute("uv", new BufferAttribute(new Float32Array(pairs), PLAN.pair));
  upstreamPositions(upstream);
  upstreamUvs(upstream);
  const own = bufferGeometry({
    position: bufferAttribute(new Float32Array(pairs), PLAN.axes),
    uv: bufferAttribute(new Float32Array(pairs), PLAN.pair),
  });
  const ball = new SphereGeometry(PLAN.radius, round, rows);
  upstreamUvs(ball);
  return {
    positions: matchesPacked(compressPositions(own), upstream, "position"),
    wideUvs: matchesPacked(compressUvs(own), upstream, "uv"),
    unitUvs: matchesPacked(
      compressUvs(sphereGeometry({ widthSegments: round, heightSegments: rows })),
      ball,
      "uv",
    ),
  };
};

const compareLines = ({ points, round, rows }: PackingCase): Readonly<Record<string, boolean>> => {
  const positions = EffArray.map((value: number) => value / PLAN.step)(points.flat());
  const colors = EffArray.map(Math.abs)(positions);
  const ball = new SphereGeometry(PLAN.radius, round, rows);
  return {
    segments: matchesWide(
      lineSegmentsGeometry({ positions, colors }),
      new LineSegmentsGeometry().setPositions(positions).setColors(colors),
    ),
    line: matchesWide(
      lineGeometry({ positions, colors }),
      new LineGeometry().setPositions(positions).setColors(colors),
    ),
    wireframe: matchesWide(
      wireframeLineGeometry(sphereGeometry({ widthSegments: round, heightSegments: rows })),
      new WireframeGeometry2(ball),
    ),
  };
};

const compare = (plan: PackingCase): Readonly<Record<string, boolean>> => ({
  ...comparePacked(plan),
  ...comparePositions(plan),
  ...compareLines(plan),
});

oracleProperty({
  id: "effect-three.geometry.packing-matches-three",
  owns: [
    "src/geometry/packing/compress.ts#compressNormals",
    "src/geometry/packing/compress.ts#compressPositions",
    "src/geometry/packing/compress.ts#compressUvs",
    "src/geometry/packing/octahedron.ts#packOctahedral",
    "src/geometry/wide-lines/segments.ts#lineGeometry",
    "src/geometry/wide-lines/segments.ts#lineSegmentsGeometry",
    "src/geometry/wide-lines/segments.ts#wireframeLineGeometry",
  ],
  law: {
    statement:
      "Packed normals, positions and texture coordinates, and the instanced ribbons of wide lines, hold the values of three@0.188.0.",
    authority:
      "three@0.188.0 examples/jsm/utils/GeometryCompressionUtils.js and examples/jsm/lines",
    limits: "Up to 24 points on a grid of 1/64 and spheres of up to 9 by 6 segments.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries(compare(plan))) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three packed geometry", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
