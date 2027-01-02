import { mat4Compose, quatFromEuler, vec3, vec4 } from "@effect-three/math/math";
import { VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { array, boolean, constantFrom, integer, record } from "fast-check";
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix3,
  Matrix4,
} from "three";
import type { TypedArray } from "three";

import type { MutableBufferAttribute, NumericTypedArray } from "./index.ts";
import {
  createBufferAttribute,
  createInstancedBufferAttribute,
  createInstancedInterleavedBuffer,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
  makeArray,
} from "./index.ts";

/** @hime5 effect-three.test.buffers-parity.plan */
const BUFFER_PLAN = {
  runs: 600,
  reach: 31,
  grain: 4,
  components: 48,
  operations: 16,
  lastItem: 7,
  stride: 6,
  offset: 2,
  shared: 3,
  tolerance: 1e-5,
} as const;

/** @hime5 effect-three.test.buffers-parity.sizes */
const ITEM_SIZES = { lone: 1, pair: 2, corner: 3, quad: 4 } as const;

/** @hime5 effect-three.test.buffers-parity.seeds */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.buffers-parity.fixed-seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.buffers-parity.turn */
const TURN = { x: 0.4, y: 1.1, zz: -0.7, order: "XYZ" } as const;

/** @hime5 effect-three.test.buffers-parity.linear */
const SLOPES = { gentle: 0.25, half: 0.5, steep: 1.25, back: -0.75 } as const;

const LINEAR = [
  SLOPES.gentle,
  SLOPES.half,
  SLOPES.back,
  SLOPES.back,
  SLOPES.steep,
  SLOPES.gentle,
  SLOPES.half,
  SLOPES.gentle,
  SLOPES.steep,
] as const;

/** @hime5 effect-three.test.buffers-parity.moved */
const MOVED = mat4Compose(
  vec3(WHOLE, -WHOLE, WHOLE),
  quatFromEuler(TURN),
  vec3(WHOLE, WHOLE, WHOLE),
);

/** @hime5 effect-three.test.buffers-parity.operation */
interface Operation {
  readonly kind: string;
  readonly corner: number;
  readonly other: number;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly size: number;
}

type OwnAttribute = Readonly<MutableBufferAttribute>;

/** @hime5 effect-three.test.buffers-parity.twins */
interface AttributeTwins {
  readonly own: OwnAttribute;
  readonly upstream: BufferAttribute | InterleavedBufferAttribute;
}

/** @hime5 effect-three.test.buffers-parity.build */
interface Build {
  readonly mine: NumericTypedArray;
  readonly theirs: TypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
}

/** @hime5 effect-three.test.buffers-parity.upstream-arrays */
const UPSTREAM_ARRAYS = {
  Int8Array: (values: readonly number[]) => new Int8Array(values),
  Uint8Array: (values: readonly number[]) => new Uint8Array(values),
  Uint8ClampedArray: (values: readonly number[]) => new Uint8ClampedArray(values),
  Int16Array: (values: readonly number[]) => new Int16Array(values),
  Uint16Array: (values: readonly number[]) => new Uint16Array(values),
  Int32Array: (values: readonly number[]) => new Int32Array(values),
  Uint32Array: (values: readonly number[]) => new Uint32Array(values),
  Float32Array: (values: readonly number[]) => new Float32Array(values),
} as const;

/** @hime5 effect-three.test.buffers-parity.stores */
const STORES: Readonly<Record<string, (build: Build) => AttributeTwins>> = {
  plain: ({ mine, theirs, itemSize, normalized }) => ({
    own: createBufferAttribute(mine, itemSize, { normalized }),
    upstream: new BufferAttribute(theirs, itemSize, normalized),
  }),
  instanced: ({ mine, theirs, itemSize, normalized }) => ({
    own: createInstancedBufferAttribute(mine, itemSize, {
      normalized,
      meshPerAttribute: BUFFER_PLAN.shared,
    }),
    upstream: new InstancedBufferAttribute(theirs, itemSize, normalized, BUFFER_PLAN.shared),
  }),
  woven: ({ mine, theirs, itemSize, normalized }) => ({
    own: createInterleavedBufferAttribute(
      createInterleavedBuffer(mine, BUFFER_PLAN.stride),
      itemSize,
      { offset: BUFFER_PLAN.offset, normalized },
    ),
    upstream: new InterleavedBufferAttribute(
      new InterleavedBuffer(theirs, BUFFER_PLAN.stride),
      itemSize,
      BUFFER_PLAN.offset,
      normalized,
    ),
  }),
  wovenInstances: ({ mine, theirs, itemSize, normalized }) => ({
    own: createInterleavedBufferAttribute(
      createInstancedInterleavedBuffer(mine, BUFFER_PLAN.stride, BUFFER_PLAN.shared),
      itemSize,
      { offset: BUFFER_PLAN.offset, normalized },
    ),
    upstream: new InterleavedBufferAttribute(
      new InstancedInterleavedBuffer(theirs, BUFFER_PLAN.stride, BUFFER_PLAN.shared),
      itemSize,
      BUFFER_PLAN.offset,
      normalized,
    ),
  }),
};

const holdsVectors = ({ array: values, itemSize }: Readonly<MutableBufferAttribute>): boolean =>
  values instanceof Float32Array && itemSize >= VEC3_SIZE;

/** @hime5 effect-three.test.buffers-parity.operations */
const OPERATIONS: Readonly<Record<string, (pair: AttributeTwins, operation: Operation) => void>> = {
  setX: ({ own, upstream }, { corner, x }) => {
    own.setX(corner, x);
    upstream.setX(corner, x);
  },
  setY: ({ own, upstream }, { corner, x }) => {
    own.setY(corner, x);
    upstream.setY(corner, x);
  },
  setDepth: ({ own, upstream }, { corner, x }) => {
    own.setZ(corner, x);
    upstream.setZ(corner, x);
  },
  setLast: ({ own, upstream }, { corner, x }) => {
    own.setW(corner, x);
    upstream.setW(corner, x);
  },
  setComponent: ({ own, upstream }, { corner, other, x }) => {
    const component = other % own.itemSize;
    own.setComponent(corner, component, x);
    upstream.setComponent(corner, component, x);
  },
  setTwo: ({ own, upstream }, { corner, x, y }) => {
    own.setXY(corner, x, y);
    upstream.setXY(corner, x, y);
  },
  setThree: ({ own, upstream }, { corner, x, y, depth }) => {
    own.setXYZ(corner, vec3(x, y, depth));
    upstream.setXYZ(corner, x, y, depth);
  },
  setFour: ({ own, upstream }, { corner, x, y, depth }) => {
    own.setXYZW(corner, vec4(x, y, { zz: depth, ww: x }));
    upstream.setXYZW(corner, x, y, depth, x);
  },
  linear: ({ own, upstream }) => {
    if (own.array instanceof Float32Array && upstream instanceof BufferAttribute) {
      own.applyMatrix3(LINEAR);
      upstream.applyMatrix3(new Matrix3().fromArray(LINEAR));
    }
  },
  move: ({ own, upstream }) => {
    if (holdsVectors(own)) {
      own.applyMatrix4(MOVED);
      upstream.applyMatrix4(new Matrix4().fromArray(MOVED));
    }
  },
  steer: ({ own, upstream }) => {
    if (holdsVectors(own)) {
      own.transformDirection(MOVED);
      upstream.transformDirection(new Matrix4().fromArray(MOVED));
    }
  },
  lean: ({ own, upstream }) => {
    if (holdsVectors(own)) {
      own.applyNormalMatrix(LINEAR);
      upstream.applyNormalMatrix(new Matrix3().fromArray(LINEAR));
    }
  },
  copyItem: ({ own, upstream }, { corner, other }) => {
    if (upstream instanceof BufferAttribute) {
      own.copyAt(corner, own, other);
      upstream.copyAt(corner, upstream, other);
    }
  },
  write: ({ own, upstream }, { corner, x, y, depth }) => {
    if (upstream instanceof BufferAttribute) {
      own.set([x, y, depth], corner);
      upstream.set([x, y, depth], corner);
    }
  },
  range: ({ own, upstream }, { corner, other }) => {
    if (upstream instanceof BufferAttribute) {
      own.addUpdateRange(corner, other);
      upstream.addUpdateRange(corner, other);
    }
  },
  unrange: ({ own, upstream }) => {
    if (upstream instanceof BufferAttribute) {
      own.clearUpdateRanges();
      upstream.clearUpdateRanges();
    }
  },
};

const readItems = (attribute: {
  readonly count: number;
  readonly itemSize: number;
  readonly getComponent: (corner: number, component: number) => number;
}): readonly number[] => {
  const { count, itemSize } = attribute;
  return EffArray.makeBy(count * itemSize, (at) =>
    attribute.getComponent(Math.floor(at / itemSize), at % itemSize),
  );
};

const upstreamVersion = (attribute: AttributeTwins["upstream"]): number => {
  if (attribute instanceof BufferAttribute) {
    return attribute.version;
  }
  return attribute.data.version;
};

const recordLeaves = (value: unknown): readonly unknown[] => {
  if (EffArray.isArray(value)) {
    return EffArray.flatMap(recordLeaves)(value);
  }
  return [value];
};

const valuesNamed = (source: unknown, names: readonly string[]): readonly unknown[] => {
  if (!Predicate.isObject(source)) {
    return [source];
  }
  return EffArray.flatMap((name: string) => recordLeaves(source[name]))(names);
};

const plainRecord = ({
  own,
  upstream,
}: AttributeTwins): Readonly<{ mine: readonly unknown[]; theirs: readonly unknown[] }> => {
  if (!(upstream instanceof BufferAttribute)) {
    return { mine: [], theirs: [] };
  }
  const mine: unknown = own.toJson();
  const theirs: unknown = upstream.toJSON();
  if (!Predicate.isObject(mine) || !Predicate.isObject(theirs)) {
    return { mine: [], theirs: [theirs] };
  }
  const names = [...new Set([...EffRecord.keys(mine), ...EffRecord.keys(theirs)])];
  return { mine: valuesNamed(mine, names), theirs: valuesNamed(theirs, names) };
};

const gapOf = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    const room = BUFFER_PLAN.tolerance * Math.max(Math.abs(upstream), WHOLE);
    return !Object.is(own, upstream) && !(Math.abs(own - upstream) <= room);
  }
  return own !== upstream;
};

const isSameList = (own: readonly unknown[], upstream: readonly unknown[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, at) => !gapOf(own[at], value)),
  );

const isSameRead = (pair: AttributeTwins): boolean => {
  const { own, upstream } = pair;
  const { mine, theirs } = plainRecord(pair);
  return (
    own.count === upstream.count &&
    own.version === upstreamVersion(upstream) &&
    isSameList([...own.array], [...upstream.array]) &&
    isSameList(readItems(own), readItems(upstream)) &&
    isSameList(mine, theirs)
  );
};

const isSamePair = (pair: AttributeTwins): boolean => {
  const copied = { own: pair.own.clone(), upstream: pair.upstream.clone() };
  const packed = pair.own.toDescriptor();
  const repacked = createBufferAttribute(packed.array, packed.itemSize, packed);
  return (
    isSameRead(pair) &&
    isSameList([...copied.own.array], [...copied.upstream.array]) &&
    isSameList(readItems(repacked), readItems(pair.upstream))
  );
};

const playOut = (
  pair: AttributeTwins,
  operations: readonly Operation[],
  observe: (name: string, value: boolean) => void,
): AttributeTwins => {
  for (const [index, move] of operations.entries()) {
    const apply = Option.fromUndefinedOr(OPERATIONS[move.kind]);
    if (Option.isSome(apply)) {
      apply.value(pair, move);
    }
    observe(`${index} ${move.kind}`, isSamePair(pair));
  }
  return pair;
};

const isSameRefresh = (pair: AttributeTwins): boolean => {
  const own = pair.own.clone();
  const upstream = pair.upstream.clone();
  own.needsUpdate = true;
  upstream.needsUpdate = true;
  return own.version === upstreamVersion(upstream);
};

/** @hime5 effect-three.test.buffers-parity.step */
const step = integer({ min: -BUFFER_PLAN.reach, max: BUFFER_PLAN.reach }).map(
  (value) => value / BUFFER_PLAN.grain,
);

/** @hime5 effect-three.test.buffers-parity.corner */
const corner = integer({ min: 0, max: BUFFER_PLAN.lastItem });

/** @hime5 effect-three.test.buffers-parity.any-operation */
const operation = record({
  kind: constantFrom(
    "setX",
    "setY",
    "setDepth",
    "setLast",
    "setComponent",
    "setTwo",
    "setThree",
    "setFour",
    "linear",
    "move",
    "steer",
    "lean",
    "copyItem",
    "write",
    "range",
    "unrange",
  ),
  corner,
  other: corner,
  x: step,
  y: step,
  depth: step,
  size: step,
});

/** @hime5 effect-three.test.buffers-parity.history */
const history = record({
  store: constantFrom("plain", "instanced", "woven", "wovenInstances"),
  format: constantFrom(
    "Int8Array",
    "Uint8Array",
    "Uint8ClampedArray",
    "Int16Array",
    "Uint16Array",
    "Int32Array",
    "Uint32Array",
    "Float32Array",
    "Float32Array",
  ),
  itemSize: constantFrom(ITEM_SIZES.lone, ITEM_SIZES.pair, ITEM_SIZES.corner, ITEM_SIZES.quad),
  normalized: boolean(),
  values: array(integer({ min: -BUFFER_PLAN.reach, max: BUFFER_PLAN.reach }), {
    minLength: BUFFER_PLAN.components,
    maxLength: BUFFER_PLAN.components,
  }),
  operations: array(operation, { minLength: 1, maxLength: BUFFER_PLAN.operations }),
});

oracleProperty({
  id: "effect-three.spatial.buffers-read-and-write-like-three",
  owns: [
    "src/buffers/component-store.ts#ComponentStore",
    "src/buffers/interleaved-attribute.ts#createInterleavedBufferAttribute",
    "src/buffers/interleaved-buffer.ts#createInterleavedBuffer",
    "src/buffers/interleaved-buffer.ts#createInstancedInterleavedBuffer",
  ],
  law: {
    statement:
      "Reading, writing, transforming, cloning and recording vertex data gives the same numbers as in three, for plain, instanced and interleaved storage.",
    authority:
      "three@0.188.0 BufferAttribute, InstancedBufferAttribute, InterleavedBuffer, InstancedInterleavedBuffer and InterleavedBufferAttribute",
    limits:
      "Forty-eight components of every number format but half floats; matrices only on single precision values of three or more components, with a relative gap of 0.00001.",
  },
  histories: { arbitrary: history, runs: BUFFER_PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: ({ store, format, itemSize, normalized, values, operations }, observe) => {
    const build = Option.fromUndefinedOr(STORES[store]);
    if (Option.isNone(build)) {
      return;
    }
    const pair = build.value({
      mine: makeArray(format, values),
      theirs: UPSTREAM_ARRAYS[format](values),
      itemSize,
      normalized,
    });
    observe("start", isSamePair(pair));
    playOut(pair, operations, observe);
    observe("refresh", isSameRefresh(pair));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three vertex data", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
