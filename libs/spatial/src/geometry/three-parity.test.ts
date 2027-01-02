import { catmullRomCurve3, createPath, createShape } from "@effect-three/math/curves";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { double, integer, record } from "fast-check";
import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  EdgesGeometry,
  ExtrudeGeometry,
  IcosahedronGeometry,
  LatheGeometry,
  OctahedronGeometry,
  Path as ThreePath,
  PlaneGeometry,
  RingGeometry,
  Shape as ThreeShape,
  ShapeGeometry,
  SphereGeometry,
  TetrahedronGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WireframeGeometry,
} from "three";
import type { BufferGeometry as ThreeGeometry } from "three";

import type { BufferGeometry, Vec2, Vec3 } from "#/types.ts";

import {
  boxGeometry,
  capsuleGeometry,
  circleGeometry,
  coneGeometry,
  cylinderGeometry,
  dodecahedronGeometry,
  edgesGeometry,
  extrudeGeometry,
  icosahedronGeometry,
  latheGeometry,
  octahedronGeometry,
  planeGeometry,
  ringGeometry,
  shapeGeometry,
  sphereGeometry,
  tetrahedronGeometry,
  torusGeometry,
  torusKnotGeometry,
  tubeGeometry,
  wireframeGeometry,
} from "./index.ts";

/** @hime5 effect-three.test.three-parity.tolerance */
const TOLERANCE = 2e-5;

/** @hime5 effect-three.test.three-parity.runs */
const RUNS = 100;

/** @hime5 effect-three.test.three-parity.fixed */
const FIXED = {
  tube: 0.3,
  quarter: 0.25,
  half: 0.5,
  bump: 1.3,
  threshold: 20,
  curveSegments: 6,
  flat: 0,
  one: 1,
  two: 2,
  three: 3,
} as const;

/** @hime5 effect-three.test.three-parity.seeds */
const FIXED_SEEDS = [FIXED.one];

/** @hime5 effect-three.test.three-parity.plan */
const planArb = record({
  width: double({ min: 0.5, max: 4, noNaN: true }),
  height: double({ min: 0.5, max: 4, noNaN: true }),
  depth: double({ min: 0.5, max: 4, noNaN: true }),
  start: double({ min: 0, max: 1, noNaN: true }),
  sweep: double({ min: 0.5, max: 2, noNaN: true }),
  across: integer({ min: 3, max: 9 }),
  down: integer({ min: 2, max: 6 }),
  detail: integer({ min: 0, max: 3 }),
});

/** @hime5 effect-three.test.three-parity.plan-shape */
interface Plan {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly start: number;
  readonly sweep: number;
  readonly across: number;
  readonly down: number;
  readonly detail: number;
}

/** @hime5 effect-three.test.three-parity.pair */
interface GeometryPair {
  readonly own: BufferGeometry;
  readonly upstream: Readonly<ThreeGeometry>;
}

const largestGap = (
  own: ArrayLike<number>,
  upstream: Iterable<number> & ArrayLike<number>,
): number => {
  if (own.length !== upstream.length) {
    return Number.POSITIVE_INFINITY;
  }
  let largest: number = FIXED.flat;
  for (const [index, value] of [...upstream].entries()) {
    const gap = Math.abs((own[index] ?? Number.NaN) - value);
    if (!(gap <= largest)) {
      largest = gap;
    }
  }
  return largest;
};

const isSameAttribute = ({ own, upstream }: GeometryPair, name: string): boolean => {
  const attribute = EffRecord.get(own.attributes, name);
  if (!upstream.hasAttribute(name)) {
    return Option.isNone(attribute);
  }
  return Option.exists(
    attribute,
    ({ array }) => largestGap(array, upstream.getAttribute(name).array) <= TOLERANCE,
  );
};

const indexOf = (own: BufferGeometry): ArrayLike<number> =>
  Option.match(own.index, { onNone: () => [], onSome: ({ array }) => array });

const isSameGroups = ({ own, upstream }: GeometryPair): boolean => {
  const mine = EffArray.flatMap(
    ({ start, count, materialIndex }: BufferGeometry["groups"][number]) => [
      start,
      count,
      materialIndex,
    ],
  )(own.groups);
  const theirs = EffArray.flatMap(
    ({ start, count, materialIndex = FIXED.flat }: ThreeGeometry["groups"][number]) => [
      start,
      count,
      materialIndex,
    ],
  )(upstream.groups);
  return largestGap(mine, theirs) === FIXED.flat;
};

const mismatchOf = (pair: GeometryPair): readonly string[] => {
  const mismatches = EffArray.filter<string>((name) => !isSameAttribute(pair, name))([
    "position",
    "normal",
    "uv",
  ]);
  const upstreamIndex = Option.fromNullishOr(pair.upstream.index).pipe(
    Option.match({ onNone: () => [], onSome: ({ array }) => [...array] }),
  );
  if (largestGap(indexOf(pair.own), upstreamIndex) !== FIXED.flat) {
    mismatches.push("index");
  }
  if (!isSameGroups(pair)) {
    mismatches.push("groups");
  }
  return mismatches;
};

const outlinePoints = ({ width, height }: Plan): readonly Vec2[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width * FIXED.bump, y: height * FIXED.half },
  { x: width, y: height },
  { x: 0, y: height },
];

const holeOf = ({ width, height }: Plan): Readonly<{ x: number; y: number; size: number }> => ({
  x: width * FIXED.half,
  y: height * FIXED.half,
  size: Math.min(width, height) * FIXED.quarter,
});

const ownOutline = (plan: Plan): ReturnType<typeof createShape> => {
  const { width, height } = plan;
  const shape = createShape();
  shape.moveTo({ x: 0, y: 0 }).lineTo({ x: width, y: 0 });
  shape.quadraticCurveTo(
    { x: width * FIXED.bump, y: height * FIXED.half },
    { x: width, y: height },
  );
  shape.lineTo({ x: 0, y: height }).lineTo({ x: 0, y: 0 });
  const { x: centerX, y: centerY, size: radius } = holeOf(plan);
  return shape.addHole(createPath().absarc({ centerX, centerY, radius }));
};

const upstreamOutline = (plan: Plan): ThreeShape => {
  const { width, height } = plan;
  const shape = new ThreeShape();
  shape.moveTo(FIXED.flat, FIXED.flat).lineTo(width, FIXED.flat);
  shape.quadraticCurveTo(width * FIXED.bump, height * FIXED.half, width, height);
  shape.lineTo(FIXED.flat, height).lineTo(FIXED.flat, FIXED.flat);
  const { x, y, size } = holeOf(plan);
  shape.holes.push(new ThreePath().absarc(x, y, size, FIXED.flat, Math.PI * FIXED.two));
  return shape;
};

const spinePoints = ({ width, height, depth }: Plan): readonly Vec3[] => [
  { x: 0, y: 0, zz: 0 },
  { x: width, y: height, zz: depth },
  { x: -width, y: height * FIXED.two, zz: depth * FIXED.half },
  { x: width * FIXED.half, y: -height, zz: depth * FIXED.three },
];

const spine = (
  plan: Plan,
  closed: boolean,
): Readonly<{ own: ReturnType<typeof catmullRomCurve3>; upstream: CatmullRomCurve3 }> => {
  const points = spinePoints(plan);
  const upstream = EffArray.map(({ x, y, zz }: Vec3) => new Vector3(x, y, zz))(points);
  return {
    own: catmullRomCurve3(points, { closed }),
    upstream: new CatmullRomCurve3(upstream, closed),
  };
};

const roundPairs = (plan: Plan): Readonly<Record<string, GeometryPair>> => {
  const { width, height, start, sweep, across, down } = plan;
  const turn = { thetaStart: start, thetaLength: sweep };
  return {
    sphere: {
      own: sphereGeometry({ radius: width, widthSegments: across, heightSegments: down }),
      upstream: new SphereGeometry(width, across, down),
    },
    slicedSphere: {
      own: sphereGeometry({
        radius: width,
        widthSegments: across,
        heightSegments: down,
        phiStart: start,
        phiLength: sweep,
        ...turn,
      }),
      upstream: new SphereGeometry(width, across, down, start, sweep, start, sweep),
    },
    circle: {
      own: circleGeometry({ radius: width, segments: across, ...turn }),
      upstream: new CircleGeometry(width, across, start, sweep),
    },
    ring: {
      own: ringGeometry({
        innerRadius: width,
        outerRadius: width + height,
        thetaSegments: across,
        phiSegments: down,
        ...turn,
      }),
      upstream: new RingGeometry(width, width + height, across, down, start, sweep),
    },
    torus: {
      own: torusGeometry({
        radius: width,
        tube: FIXED.tube,
        radialSegments: across,
        tubularSegments: down,
        arc: sweep,
        ...turn,
      }),
      upstream: new TorusGeometry(width, FIXED.tube, across, down, sweep, start, sweep),
    },
  };
};

const solidPairs = (plan: Plan): Readonly<Record<string, GeometryPair>> => {
  const { width, height, depth, start, sweep, across, down } = plan;
  const turn = { thetaStart: start, thetaLength: sweep };
  const sides = { radialSegments: across, heightSegments: down };
  return {
    box: {
      own: boxGeometry({ width, height, depth, widthSegments: across, heightSegments: down }),
      upstream: new BoxGeometry(width, height, depth, across, down),
    },
    plane: {
      own: planeGeometry({ width, height, widthSegments: across, heightSegments: down }),
      upstream: new PlaneGeometry(width, height, across, down),
    },
    cylinder: {
      own: cylinderGeometry({
        radiusTop: width,
        radiusBottom: height,
        height: depth,
        ...sides,
        ...turn,
      }),
      upstream: new CylinderGeometry(width, height, depth, across, down, false, start, sweep),
    },
    cone: {
      own: coneGeometry({ radius: width, height, ...sides }),
      upstream: new ConeGeometry(width, height, across, down),
    },
    capsule: {
      own: capsuleGeometry({ radius: width, height, capSegments: down, ...sides }),
      upstream: new CapsuleGeometry(width, height, down, across, down),
    },
  };
};

const facetedPairs = ({ width, detail }: Plan): Readonly<Record<string, GeometryPair>> => ({
  tetrahedron: {
    own: tetrahedronGeometry(width, detail),
    upstream: new TetrahedronGeometry(width, detail),
  },
  octahedron: {
    own: octahedronGeometry(width, detail),
    upstream: new OctahedronGeometry(width, detail),
  },
  icosahedron: {
    own: icosahedronGeometry(width, detail),
    upstream: new IcosahedronGeometry(width, detail),
  },
  dodecahedron: {
    own: dodecahedronGeometry(width, detail),
    upstream: new DodecahedronGeometry(width, detail),
  },
});

const sweptPairs = (plan: Plan): Readonly<Record<string, GeometryPair>> => {
  const { width, start, sweep, across, down } = plan;
  const outline = outlinePoints(plan);
  const open = spine(plan, false);
  const closed = spine(plan, true);
  const tube = {
    tubularSegments: across * FIXED.three,
    radius: FIXED.tube,
    radialSegments: across,
  };
  const turned = EffArray.map(({ x, y }: Vec2) => new Vector2(x, y))(outline);
  return {
    lathe: {
      own: latheGeometry(outline, { segments: across, phiStart: start, phiLength: sweep }),
      upstream: new LatheGeometry(turned, across, start, sweep),
    },
    tube: {
      own: tubeGeometry(open.own, tube),
      upstream: new TubeGeometry(open.upstream, tube.tubularSegments, tube.radius, across),
    },
    closedTube: {
      own: tubeGeometry(closed.own, { ...tube, closed: true }),
      upstream: new TubeGeometry(closed.upstream, tube.tubularSegments, tube.radius, across, true),
    },
    knot: {
      own: torusKnotGeometry({
        radius: width,
        tube: FIXED.tube,
        tubularSegments: tube.tubularSegments,
        radialSegments: down,
      }),
      upstream: new TorusKnotGeometry(width, FIXED.tube, tube.tubularSegments, down),
    },
  };
};

const outlinePairs = (plan: Plan): Readonly<Record<string, GeometryPair>> => {
  const own = ownOutline(plan);
  const upstream = upstreamOutline(plan);
  const bevel = {
    depth: plan.depth,
    steps: plan.down,
    bevelThickness: FIXED.tube,
    bevelSize: FIXED.quarter * FIXED.half,
    bevelOffset: -FIXED.quarter * FIXED.quarter,
    bevelSegments: plan.detail,
    curveSegments: FIXED.curveSegments,
  };
  const path = spine(plan, false);
  return {
    shape: { own: shapeGeometry(own), upstream: new ShapeGeometry(upstream) },
    shapes: {
      own: shapeGeometry([own, own], FIXED.curveSegments),
      upstream: new ShapeGeometry([upstream, upstream], FIXED.curveSegments),
    },
    bevelled: { own: extrudeGeometry(own, bevel), upstream: new ExtrudeGeometry(upstream, bevel) },
    straight: {
      own: extrudeGeometry([own, own], { bevelEnabled: false }),
      upstream: new ExtrudeGeometry([upstream, upstream], { bevelEnabled: false }),
    },
    alongPath: {
      own: extrudeGeometry(own, { steps: plan.across, extrudePath: path.own }),
      upstream: new ExtrudeGeometry(upstream, { steps: plan.across, extrudePath: path.upstream }),
    },
  };
};

const linePairs = (plan: Plan): Readonly<Record<string, GeometryPair>> => {
  const { own, upstream } = {
    own: cylinderGeometry({ radiusTop: plan.width, radialSegments: plan.across }),
    upstream: new CylinderGeometry(plan.width, FIXED.one, FIXED.one, plan.across),
  };
  return {
    edges: {
      own: edgesGeometry(own, FIXED.threshold),
      upstream: new EdgesGeometry(upstream, FIXED.threshold),
    },
    wireframe: { own: wireframeGeometry(own), upstream: new WireframeGeometry(upstream) },
  };
};

const defaultPairs = (): Readonly<Record<string, GeometryPair>> => ({
  sphere: { own: sphereGeometry(), upstream: new SphereGeometry() },
  circle: { own: circleGeometry(), upstream: new CircleGeometry() },
  ring: { own: ringGeometry(), upstream: new RingGeometry() },
  torus: { own: torusGeometry(), upstream: new TorusGeometry() },
  cylinder: { own: cylinderGeometry(), upstream: new CylinderGeometry() },
  cone: { own: coneGeometry(), upstream: new ConeGeometry() },
  capsule: { own: capsuleGeometry(), upstream: new CapsuleGeometry() },
  lathe: { own: latheGeometry(), upstream: new LatheGeometry() },
  tube: { own: tubeGeometry(), upstream: new TubeGeometry() },
  knot: { own: torusKnotGeometry(), upstream: new TorusKnotGeometry() },
  shape: { own: shapeGeometry(), upstream: new ShapeGeometry() },
  extrude: { own: extrudeGeometry(), upstream: new ExtrudeGeometry() },
});

const listMismatches = (pairs: Readonly<Record<string, GeometryPair>>): string => {
  const names = EffArray.flatMap(([name, pair]: readonly [string, GeometryPair]) =>
    EffArray.map((part: string) => `${name}.${part}`)(mismatchOf(pair)),
  )(EffRecord.toEntries(pairs));
  return EffArray.join(" ")(names);
};

oracleProperty({
  id: "effect-three.geometry.matches-every-three-vertex",
  owns: [
    "src/geometry/bevel.ts#pushDirections",
    "src/geometry/edges.ts#edgesGeometry",
    "src/geometry/extrude.ts#extrudeGeometry",
    "src/geometry/outlines.ts#shapeGeometry",
    "src/geometry/polyhedron.ts#polyhedronGeometry",
    "src/geometry/rounds.ts#sphereGeometry",
    "src/geometry/solids.ts#cylinderGeometry",
    "src/geometry/sweeps.ts#tubeGeometry",
  ],
  law: {
    statement:
      "Every geometry has the vertices, normals, uvs, indices and groups of its three@0.188.0 counterpart, in the same order.",
    authority: "three@0.188.0 geometries",
    limits: "Sizes in [0.5, 4], 3 to 9 segments, subdivision detail up to 3.",
  },
  histories: { arbitrary: planArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: () => "",
  driver: (plan, observe) => {
    observe("rounds", listMismatches(roundPairs(plan)));
    observe("solids", listMismatches(solidPairs(plan)));
    observe("faceted", listMismatches(facetedPairs(plan)));
    observe("swept", listMismatches(sweptPairs(plan)));
    observe("outlines", listMismatches(outlinePairs(plan)));
    observe("lines", listMismatches(linePairs(plan)));
    observe("defaults", listMismatches(defaultPairs()));
  },
  check: (_plan, observations: readonly Observation[], expected) => {
    const broken = EffArray.findFirst(observations, ({ value }) => value !== expected);
    return broken.pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three geometry", value, expected)),
      ),
      Option.getOrElse(() => pass),
    );
  },
});
