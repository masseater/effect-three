import { NOTHING, TWICE, VEC2_SIZE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as EffArray,
  Effect,
  Equal,
  Option,
  Order,
  Predicate,
  Record as EffRecord,
  Schema,
} from "effect";
import { array, boolean, constantFrom, integer, record } from "fast-check";
import {
  BufferAttribute,
  BufferGeometry,
  BufferGeometryLoader,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  IntType,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  StreamReadUsage,
} from "three";

import { parseGeometryJson } from "./index.ts";

/** @hime5 effect-three.test.geometry-json.plan */
const JSON_PLAN = {
  runs: 300,
  reach: 100,
  components: 60,
  stride: 5,
  uvStart: 3,
  repeat: 3,
  instances: 7,
  label: "stone",
} as const;

/** @hime5 effect-three.test.geometry-json.seeds */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.geometry-json.fixed-seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.geometry-json.renamed */
const RANDOM_NAMES: ReadonlySet<string> = new Set(["uuid", "buffer"]);

/** @hime5 effect-three.test.geometry-json.pools */
const POOL_NAMES: ReadonlySet<string> = new Set(["interleavedBuffers", "arrayBuffers"]);

/** @hime5 effect-three.test.geometry-json.shape */
interface JsonShape {
  readonly numbers: readonly number[];
  readonly format: "bytes" | "floats" | "shorts";
  readonly isInstanced: boolean;
  readonly isCounted: boolean;
  readonly isWoven: boolean;
  readonly isNormalized: boolean;
  readonly isMeasured: boolean;
  readonly hasMorph: boolean;
  readonly hasGroups: boolean;
}

/** @hime5 effect-three.test.geometry-json.makers */
const ARRAYS = {
  bytes: (numbers: readonly number[]) => Int8Array.from(numbers),
  floats: (numbers: readonly number[]) => Float32Array.from(numbers),
  shorts: (numbers: readonly number[]) => Uint16Array.from(numbers),
} as const;

const bareGeometry = ({ isInstanced, isCounted }: JsonShape): BufferGeometry => {
  if (!isInstanced) {
    return new BufferGeometry();
  }
  const geometry = new InstancedBufferGeometry();
  if (isCounted) {
    geometry.instanceCount = JSON_PLAN.instances;
  }
  return geometry;
};

const plainParts = (shape: JsonShape): readonly BufferAttribute[] => {
  const { numbers, format, isNormalized } = shape;
  const place = new BufferAttribute(Float32Array.from(numbers), VEC3_SIZE);
  place.name = JSON_PLAN.label;
  const values = ARRAYS[format](numbers);
  if (shape.isInstanced) {
    const steps = new InstancedBufferAttribute(values, VEC2_SIZE, isNormalized, JSON_PLAN.repeat);
    return [place, steps.setUsage(DynamicDrawUsage)];
  }
  const mark = new BufferAttribute(values, VEC2_SIZE, isNormalized);
  mark.gpuType = IntType;
  return [place, mark];
};

const wovenParts = (shape: JsonShape): readonly InterleavedBufferAttribute[] => {
  const values = ARRAYS[shape.format](shape.numbers);
  let data = new InterleavedBuffer(values, JSON_PLAN.stride);
  if (shape.isInstanced) {
    data = new InstancedInterleavedBuffer(values, JSON_PLAN.stride, JSON_PLAN.repeat);
  }
  data.setUsage(StreamReadUsage);
  return [
    new InterleavedBufferAttribute(data, VEC3_SIZE, NOTHING),
    new InterleavedBufferAttribute(data, VEC2_SIZE, JSON_PLAN.uvStart, shape.isNormalized),
  ];
};

const partsOf = (shape: JsonShape): readonly (BufferAttribute | InterleavedBufferAttribute)[] => {
  if (shape.isWoven) {
    return wovenParts(shape);
  }
  return plainParts(shape);
};

const withParts = (geometry: BufferGeometry, shape: JsonShape): BufferGeometry => {
  const parts = partsOf(shape);
  for (const [at, part] of parts.entries()) {
    geometry.setAttribute(`part${String(at)}`, part);
  }
  const corners = new BufferAttribute(Float32Array.from(shape.numbers), VEC3_SIZE);
  return geometry.setAttribute("position", corners).setIndex([NOTHING, WHOLE, TWICE]);
};

const withTraits = (geometry: BufferGeometry, shape: JsonShape): BufferGeometry => {
  if (shape.hasMorph) {
    geometry.morphAttributes.position = plainParts(shape).slice(NOTHING, WHOLE);
    geometry.morphTargetsRelative = true;
  }
  if (shape.hasGroups) {
    geometry.addGroup(NOTHING, VEC3_SIZE);
    geometry.addGroup(VEC3_SIZE, Number.POSITIVE_INFINITY, WHOLE);
  }
  if (shape.isMeasured) {
    geometry.computeBoundingSphere();
  }
  return geometry;
};

const upstreamJson = (shape: JsonShape): unknown => {
  const geometry = withTraits(withParts(bareGeometry(shape), shape), shape);
  geometry.name = JSON_PLAN.label;
  geometry.userData = { weight: shape.numbers.length };
  return geometry.toJSON();
};

const settled = (value: unknown): unknown => {
  if (EffArray.isArray(value)) {
    return EffArray.map(settled)(value);
  }
  if (!Predicate.isObject(value)) {
    return value;
  }
  const settledEntry = (name: string): readonly unknown[] => {
    const inner = value[name];
    if (POOL_NAMES.has(name) && Predicate.isObject(inner)) {
      return [name, settled(EffRecord.values(inner))];
    }
    if (RANDOM_NAMES.has(name) || Predicate.isUndefined(inner)) {
      return [];
    }
    if (name === "data" && Predicate.isString(inner)) {
      return [name];
    }
    return [name, settled(inner)];
  };
  const names = EffArray.sortWith(EffRecord.keys(value), (name) => name, Order.String);
  return EffArray.flatMap(settledEntry)(names);
};

/** @hime5 effect-three.test.geometry-json.text */
const TextSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 effect-three.test.geometry-json.numbers */
const numbers = array(integer({ min: 0, max: JSON_PLAN.reach }), {
  minLength: JSON_PLAN.components,
  maxLength: JSON_PLAN.components,
});

const readBack = Effect.fn(function* readBack(shape: JsonShape) {
  const text = yield* Schema.encodeEffect(TextSchema)(upstreamJson(shape));
  const json = yield* Schema.decodeEffect(TextSchema)(text);
  const own = yield* parseGeometryJson(json);
  const upstream = new BufferGeometryLoader().parse(json);
  return Equal.equals(settled(own.toJson()), settled(upstream.toJSON()));
});

oracleProperty({
  id: "effect-three.spatial.geometry-json-reads-like-three",
  owns: ["src/buffer-geometry/parse-geometry.ts#parseGeometryJson"],
  law: {
    statement: "A geometry read from a three file has the same attributes, groups and bounds.",
    authority: "three@0.188.0 BufferGeometryLoader",
    limits: "Twenty corners, three array formats, one morph target and two groups.",
  },
  histories: {
    arbitrary: record({
      numbers,
      format: constantFrom("bytes", "floats", "shorts"),
      isInstanced: boolean(),
      isCounted: boolean(),
      isWoven: boolean(),
      isNormalized: boolean(),
      isMeasured: boolean(),
      hasMorph: boolean(),
      hasGroups: boolean(),
    }),
    runs: JSON_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (shape, observe) =>
    Effect.runPromise(
      readBack(shape).pipe(
        Effect.tap((isSame) =>
          Effect.sync(() => {
            observe("read back", isSame);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_shape, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three geometry file", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
