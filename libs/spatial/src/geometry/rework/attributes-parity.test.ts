import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, boolean, double, integer, record } from "fast-check";
import {
  BufferAttribute,
  Float32BufferAttribute,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  SphereGeometry,
} from "three";
import {
  computeMorphedAttributes as upstreamMorphed,
  computeMikkTSpaceTangents,
  deepCloneAttribute as upstreamClone,
  estimateBytesUsed as upstreamBytes,
  mergeAttributes as upstreamMerge,
  mergeVertices as upstreamVertices,
  remapAttribute as upstreamRemap,
} from "three/addons/utils/BufferGeometryUtils.js";

import {
  computeMikkTangents,
  computeMorphedAttributes,
  createBufferAttribute,
  createBufferGeometryHandle,
  deepCloneAttribute,
  deinterleaveAttribute,
  deinterleaveGeometry,
  estimateBytesUsed,
  interleaveAttributes,
  mergeAttributes,
  mergeVertices,
  remapAttribute,
  sphereGeometry,
} from "#/geometry/index.ts";

/** @hime5 effect-three.test.attributes-parity.plan */
const PLAN = {
  tolerance: 1e-5,
  runs: 60,
  wide: 3,
  narrow: 2,
  stride: 5,
  first: 0,
  radius: 1,
  sides: 5,
  rows: 4,
} as const;

/** @hime5 effect-three.test.attributes-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.attributes-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.attributes-parity.case */
const caseArb = record({
  bytes: array(integer({ min: -127, max: 127 }), { minLength: 18, maxLength: 18 }),
  influence: double({ min: -1, max: 1, noNaN: true }),
  isNormalized: boolean(),
  isRelative: boolean(),
});

/** @hime5 effect-three.test.attributes-parity.plan-shape */
interface AttributeCase {
  readonly bytes: readonly number[];
  readonly influence: number;
  readonly isNormalized: boolean;
  readonly isRelative: boolean;
}

/** @hime5 effect-three.test.attributes-parity.picked-vertices */
const PICKED = EffArray.map(Number)(EffArray.fromIterable("3141"));

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

const makeTangents = (positions: Float32Array): Float32Array =>
  new Float32Array(EffArray.makeBy((positions.length / PLAN.wide) * PLAN.rows, Math.sin));

const numbersOf = ({ array: numbers }: Readonly<{ array: ArrayLike<number> }>): readonly number[] =>
  EffArray.makeBy(numbers.length, (at) => numbers[at] ?? Number.NaN);

const compareLayouts = ({
  bytes,
  isNormalized,
}: AttributeCase): Readonly<Record<string, boolean>> => {
  const own = createBufferAttribute(new Int8Array(bytes), PLAN.wide, { normalized: isNormalized });
  const narrow = createBufferAttribute(own.array.slice(own.count), PLAN.narrow);
  const mixed = Option.getOrElse(interleaveAttributes([own, narrow]), () => []);
  const [wideView = own, narrowView = narrow] = mixed;
  const buffer = new InterleavedBuffer(new Int8Array(wideView.array), PLAN.stride);
  const upstream = new InterleavedBufferAttribute(buffer, PLAN.wide, PLAN.first, isNormalized);
  const geometry = createBufferGeometryHandle({ attributes: { position: own } });
  geometry.setAttribute("position", wideView);
  const pulled = EffArray.flatMap(numbersOf)(
    EffRecord.values(deinterleaveGeometry(geometry).attributes),
  );
  return {
    interleaved: isClose(
      EffArray.makeBy(own.count, (vertex) => upstream.getY(vertex)),
      EffArray.makeBy(own.count, (vertex) => own.getY(vertex)),
    ),
    split: isClose([...deinterleaveAttribute(narrowView).array], [...narrow.array]),
    geometry: isClose(pulled, [...own.array]),
  };
};

const compareAttributes = ({
  bytes,
  isNormalized,
}: AttributeCase): Readonly<Record<string, boolean>> => {
  const own = createBufferAttribute(new Int8Array(bytes), PLAN.wide, { normalized: isNormalized });
  const upstream = new BufferAttribute(new Int8Array(bytes), PLAN.wide, isNormalized);
  const described = own.toDescriptor();
  const merged = mergeAttributes([described, described]).pipe(
    Option.map(({ array: joined }) => [...joined]),
    Option.getOrElse((): readonly number[] => []),
  );
  return {
    merge: isClose(merged, [...upstreamMerge([upstream, upstream]).array]),
    remap: isClose(
      [...remapAttribute(described, PICKED).array],
      [...upstreamRemap(upstream, PICKED).array],
    ),
    clone: isClose([...deepCloneAttribute(own).array], [...upstreamClone(upstream).array]),
  };
};

const ownBall = (): ReturnType<typeof sphereGeometry> =>
  sphereGeometry({
    radius: PLAN.radius,
    widthSegments: PLAN.sides,
    heightSegments: PLAN.rows,
  });

const morphTarget = (): readonly number[] => {
  const ball = new SphereGeometry(PLAN.radius, PLAN.sides, PLAN.rows);
  return EffArray.map((value: number, place) => value + Math.cos(place))([
    ...ball.getAttribute("position").array,
  ]);
};

const upstreamMorph = ({ influence, isRelative }: AttributeCase): readonly number[] => {
  const ball = new SphereGeometry(PLAN.radius, PLAN.sides, PLAN.rows);
  ball.morphTargetsRelative = isRelative;
  ball.morphAttributes.position = [new Float32BufferAttribute(morphTarget(), PLAN.wide)];
  const mesh = new Mesh(ball);
  mesh.morphTargetInfluences = [influence];
  const morphed = upstreamMorphed(mesh);
  if (
    "morphedPositionAttribute" in morphed &&
    morphed.morphedPositionAttribute instanceof BufferAttribute
  ) {
    return [...morphed.morphedPositionAttribute.array];
  }
  return [];
};

const compareMorphs = (plan: AttributeCase): boolean => {
  const morph = createBufferAttribute(new Float32Array(morphTarget()), PLAN.wide).toDescriptor();
  const morphed = computeMorphedAttributes({
    geometry: {
      ...ownBall(),
      morphAttributes: { position: [morph] },
      morphTargetsRelative: plan.isRelative,
    },
    morphTargetInfluences: [plan.influence],
  });
  return isClose(
    morphed.pipe(
      Option.map(({ position }) => numbersOf(position)),
      Option.getOrElse((): readonly number[] => []),
    ),
    upstreamMorph(plan),
  );
};

const compareTangents = ({ isRelative }: AttributeCase): boolean => {
  const library = { isReady: true, generateTangents: makeTangents };
  const upstream = computeMikkTSpaceTangents(
    new SphereGeometry(PLAN.radius, PLAN.sides, PLAN.rows),
    library,
    isRelative,
  );
  const own = computeMikkTangents(ownBall(), makeTangents, isRelative).pipe(
    Option.flatMap(({ attributes }) => EffRecord.get(attributes, "tangent")),
    Option.map(({ array: numbers }) => [...numbers]),
    Option.getOrElse((): readonly number[] => []),
  );
  return isClose(own, [...upstream.getAttribute("tangent").array]);
};

const compare = (plan: AttributeCase): Readonly<Record<string, boolean>> => ({
  ...compareLayouts(plan),
  ...compareAttributes(plan),
  morph: compareMorphs(plan),
  tangents: compareTangents(plan),
  bytes:
    estimateBytesUsed(mergeVertices(ownBall())) ===
    upstreamBytes(upstreamVertices(new SphereGeometry(PLAN.radius, PLAN.sides, PLAN.rows))),
});

oracleProperty({
  id: "effect-three.geometry.attribute-tools-match-three",
  owns: [
    "src/geometry/rework/attribute-tools.ts#estimateBytesUsed",
    "src/geometry/rework/attribute-tools.ts#mergeAttributes",
    "src/geometry/rework/attribute-tools.ts#remapAttribute",
    "src/geometry/rework/interleaving.ts#deinterleaveAttribute",
    "src/geometry/rework/interleaving.ts#interleaveAttributes",
    "src/geometry/rework/mikk-tangents.ts#computeMikkTangents",
    "src/geometry/rework/morphed-attributes.ts#computeMorphedAttributes",
  ],
  law: {
    statement:
      "Merging, remapping, interleaving and morphing attributes give the numbers of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/utils/BufferGeometryUtils.js",
    limits:
      "Signed byte attributes of 6 vertices and a sphere with one morph target; the tangent generator is a stand-in.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three attribute tools", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
