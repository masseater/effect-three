import { NO_ITEMS } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { boolean, double, integer, record } from "fast-check";
import {
  BoxGeometry,
  CylinderGeometry,
  SphereGeometry,
  TriangleFanDrawMode,
  TriangleStripDrawMode,
} from "three";
import type { BufferGeometry as UpstreamGeometry } from "three";
import { EdgeSplitModifier } from "three/addons/modifiers/EdgeSplitModifier.js";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import {
  mergeGroups as upstreamGroups,
  mergeVertices as upstreamVertices,
  toCreasedNormals as upstreamCreased,
  toTrianglesDrawMode,
} from "three/addons/utils/BufferGeometryUtils.js";

import {
  boxGeometry,
  cylinderGeometry,
  edgeSplitGeometry,
  mergeGroups,
  mergeVertices,
  sphereGeometry,
  tessellateGeometry,
  toCreasedNormals,
  toNonIndexed,
  triangleFanToTriangles,
  triangleStripToTriangles,
} from "#/geometry/index.ts";
import type { BufferGeometry as OwnGeometry } from "#/types.ts";

/** @hime5 effect-three.test.rework-parity.plan */
const PLAN = { tolerance: 3e-5, runs: 60, materials: 2, tall: 1 } as const;

/** @hime5 effect-three.test.rework-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.rework-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.rework-parity.size */
const sizeArb = double({ min: 0.4, max: 2, noNaN: true });

/** @hime5 effect-three.test.rework-parity.count */
const countArb = integer({ min: 1, max: 4 });

/** @hime5 effect-three.test.rework-parity.case */
const caseArb = record({
  width: sizeArb,
  height: sizeArb,
  across: countArb,
  down: countArb,
  angle: double({ min: 0.1, max: 3, noNaN: true }),
  shape: integer({ min: 0, max: 2 }),
  isFlat: boolean(),
  isKept: boolean(),
});

/** @hime5 effect-three.test.rework-parity.plan-shape */
interface ReworkCase {
  readonly width: number;
  readonly height: number;
  readonly across: number;
  readonly down: number;
  readonly angle: number;
  readonly shape: number;
  readonly isFlat: boolean;
  readonly isKept: boolean;
}

/** @hime5 effect-three.test.rework-parity.compared-shape */
interface GeometryPair {
  readonly own: OwnGeometry;
  readonly upstream: UpstreamGeometry;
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
  attribute: Option.Option<Readonly<{ array: ArrayLike<number> }>>,
): readonly number[] =>
  attribute.pipe(
    Option.map(({ array }) => EffArray.makeBy(array.length, (at) => array[at] ?? Number.NaN)),
    Option.getOrElse((): readonly number[] => []),
  );

const matches = (own: OwnGeometry, upstream: UpstreamGeometry): boolean =>
  isClose(numbersOf(own.index), numbersOf(Option.fromNullOr(upstream.index))) &&
  pipe(
    EffArray.union(EffRecord.keys(own.attributes), EffRecord.keys(upstream.attributes)),
    EffArray.every((name) =>
      isClose(
        numbersOf(EffRecord.get(own.attributes, name)),
        numbersOf(EffRecord.get(upstream.attributes, name)),
      ),
    ),
  );

const shapePair = ({ across, down, height, shape, width }: ReworkCase): GeometryPair => {
  const round = across + PLAN.materials;
  const rows = down + PLAN.materials;
  const pairs = [
    {
      own: boxGeometry({ width, height, widthSegments: across, heightSegments: down }),
      upstream: new BoxGeometry(width, height, PLAN.tall, across, down),
    },
    {
      own: sphereGeometry({ radius: width, widthSegments: round, heightSegments: rows }),
      upstream: new SphereGeometry(width, round, rows),
    },
  ];
  return (
    pairs[shape] ?? {
      own: cylinderGeometry({
        radiusTop: width,
        radiusBottom: height,
        height,
        radialSegments: round,
        heightSegments: down,
      }),
      upstream: new CylinderGeometry(width, height, height, round, down),
    }
  );
};

const makePair = (plan: ReworkCase): GeometryPair => {
  const { own, upstream } = shapePair(plan);
  if (plan.isFlat) {
    return { own: toNonIndexed(own), upstream: upstream.toNonIndexed() };
  }
  return { own, upstream };
};

const compareLists = ({ own, upstream }: GeometryPair): Readonly<Record<string, boolean>> => {
  const grouped = upstreamGroups(upstream.clone());
  const merged = mergeGroups(own);
  return {
    strip: matches(
      triangleStripToTriangles(own),
      toTrianglesDrawMode(upstream.clone(), TriangleStripDrawMode),
    ),
    fan: matches(
      triangleFanToTriangles(own),
      toTrianglesDrawMode(upstream.clone(), TriangleFanDrawMode),
    ),
    groups:
      merged.groups.length === NO_ITEMS ||
      (matches(merged, grouped) &&
        isClose(
          EffArray.flatMap(({ count, start }: OwnGeometry["groups"][number]) => [start, count])(
            merged.groups,
          ),
          EffArray.flatMap(({ count, start }: UpstreamGeometry["groups"][number]) => [
            start,
            count,
          ])(grouped.groups),
        )),
  };
};

const compare = (plan: ReworkCase): Readonly<Record<string, boolean>> => {
  const { own, upstream } = makePair(plan);
  const { angle, isKept, across } = plan;
  const edge = plan.width / across;
  return {
    vertices: matches(mergeVertices(own), upstreamVertices(upstream.clone())),
    creased: matches(toCreasedNormals(own, angle), upstreamCreased(upstream.clone(), angle)),
    edges: matches(
      edgeSplitGeometry(own, angle, isKept),
      new EdgeSplitModifier().modify(upstream.clone(), angle, isKept),
    ),
    tessellate: matches(
      tessellateGeometry(own, edge, across),
      new TessellateModifier(edge, across).modify(upstream.clone()),
    ),
    ...compareLists({ own, upstream }),
  };
};

oracleProperty({
  id: "effect-three.geometry.rework-matches-three",
  owns: [
    "src/geometry/rework/creased-normals.ts#toCreasedNormals",
    "src/geometry/rework/edge-groups.ts#findEdgeSplits",
    "src/geometry/rework/edge-split.ts#edgeSplitGeometry",
    "src/geometry/rework/merge-vertices.ts#mergeVertices",
    "src/geometry/rework/tessellate.ts#tessellateGeometry",
    "src/geometry/rework/triangle-lists.ts#mergeGroups",
    "src/geometry/rework/triangle-lists.ts#triangleStripToTriangles",
  ],
  law: {
    statement:
      "Merging vertices and groups, creasing normals, splitting edges, tessellating and unrolling strips give the buffers of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/utils/BufferGeometryUtils.js and examples/jsm/modifiers",
    limits: "Boxes, spheres and cylinders of up to 6 segments, indexed or not.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three geometry rework", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
