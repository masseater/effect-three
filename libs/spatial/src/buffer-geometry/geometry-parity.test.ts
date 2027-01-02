import { mat4Compose, quatFromEuler, vec3 } from "@effect-three/math/math";
import { NOTHING, VEC2_SIZE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Order, Predicate, Record as EffRecord, pipe } from "effect";
import { array, boolean, constantFrom, integer, record } from "fast-check";
import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";

import type { MutableBufferAttribute } from "#/buffers/index.ts";
import {
  createBufferAttribute,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
} from "#/buffers/index.ts";

import type { MutableBufferGeometry } from "./index.ts";
import { createBufferGeometryHandle, createInstancedBufferGeometry } from "./index.ts";

/** @hime5 effect-three.test.geometry-parity.plan */
const GEOMETRY_PLAN = {
  runs: 400,
  reach: 31,
  grain: 4,
  corners: 9,
  lastCorner: 8,
  coordinates: 27,
  operations: 10,
  tolerance: 2e-3,
  instances: 5,
  smallest: 1,
  largest: 8,
  label: "part",
} as const;

/** @hime5 effect-three.test.geometry-parity.seeds */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.geometry-parity.fixed-seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.geometry-parity.skipped */
const UNSHARED_NAMES: ReadonlySet<string> = new Set(["uuid", "buffer"]);

/** @hime5 effect-three.test.geometry-parity.keyed */
const KEYED_NAMES: ReadonlySet<string> = new Set(["interleavedBuffers", "arrayBuffers"]);

/** @hime5 effect-three.test.geometry-parity.operation */
interface Operation {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly size: number;
}

/** @hime5 effect-three.test.geometry-parity.own-geometry */
type OwnGeometry = Omit<
  Readonly<MutableBufferGeometry>,
  "attributes" | "drawRange" | "extraAttributes" | "index" | "morphAttributes"
> &
  Readonly<{ drawRange: Readonly<{ start: number; count: number }> }>;

/** @hime5 effect-three.test.geometry-parity.twins */
interface GeometryTwins {
  readonly own: OwnGeometry;
  readonly upstream: BufferGeometry;
}

/** @hime5 effect-three.test.geometry-parity.plan-shape */
interface Shape {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
  readonly isIndexed: boolean;
  readonly isInstanced: boolean;
  readonly isWoven: boolean;
  readonly hasMorph: boolean;
  readonly isRelative: boolean;
  readonly hasGroups: boolean;
  readonly hasFlatUvs: boolean;
}

/** @hime5 effect-three.test.geometry-parity.woven */
const WOVEN = { stride: 5, uvStart: 3 } as const;

const weave = (positions: readonly number[], uvs: readonly number[]): Float32Array => {
  const count = positions.length / VEC3_SIZE;
  return Float32Array.from(
    EffArray.flatten(
      EffArray.makeBy(count, (at) => [
        ...positions.slice(at * VEC3_SIZE, (at + WHOLE) * VEC3_SIZE),
        ...uvs.slice(at * VEC2_SIZE, (at + WHOLE) * VEC2_SIZE),
      ]),
    ),
  );
};

const uvsOf = ({ positions, hasFlatUvs }: Shape): readonly number[] =>
  EffArray.makeBy((positions.length / VEC3_SIZE) * VEC2_SIZE, (at) => {
    if (hasFlatUvs) {
      return NOTHING;
    }
    return positions[at] ?? NOTHING;
  });

const morphOf = ({ positions }: Shape): Float32Array =>
  Float32Array.from(positions).map((value) => value / VEC2_SIZE);

const ownGeometry = (shape: Shape): MutableBufferGeometry => {
  const morphAttributes: Record<string, readonly MutableBufferAttribute[]> = {};
  if (shape.hasMorph) {
    morphAttributes["position"] = [createBufferAttribute(morphOf(shape), VEC3_SIZE)];
  }
  const init = { morphAttributes, morphTargetsRelative: shape.isRelative };
  let geometry = createBufferGeometryHandle(init);
  if (shape.isInstanced) {
    geometry = createInstancedBufferGeometry({ ...init, instanceCount: GEOMETRY_PLAN.instances });
  }
  geometry.name = GEOMETRY_PLAN.label;
  geometry.userData = { flat: shape.hasFlatUvs };
  return geometry;
};

const bareGeometry = (shape: Shape): BufferGeometry => {
  if (!shape.isInstanced) {
    return new BufferGeometry();
  }
  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = GEOMETRY_PLAN.instances;
  return geometry;
};

const upstreamGeometry = (shape: Shape): BufferGeometry => {
  const geometry = bareGeometry(shape);
  if (shape.hasMorph) {
    geometry.morphAttributes.position = [new BufferAttribute(morphOf(shape), VEC3_SIZE)];
  }
  geometry.morphTargetsRelative = shape.isRelative;
  geometry.name = GEOMETRY_PLAN.label;
  geometry.userData = { flat: shape.hasFlatUvs };
  return geometry;
};

const fillPlain = ({ own, upstream }: GeometryTwins, shape: Shape): GeometryTwins => {
  const uvs = Float32Array.from(uvsOf(shape));
  const positions = Float32Array.from(shape.positions);
  own
    .setAttribute("position", createBufferAttribute(positions.slice(NOTHING), VEC3_SIZE))
    .setAttribute("uv", createBufferAttribute(uvs.slice(NOTHING), VEC2_SIZE));
  upstream
    .setAttribute("position", new BufferAttribute(positions, VEC3_SIZE))
    .setAttribute("uv", new BufferAttribute(uvs, VEC2_SIZE));
  return { own, upstream };
};

const fillWoven = ({ own, upstream }: GeometryTwins, shape: Shape): GeometryTwins => {
  const values = weave(shape.positions, uvsOf(shape));
  const mine = createInterleavedBuffer(values.slice(NOTHING), WOVEN.stride);
  const theirs = new InterleavedBuffer(values, WOVEN.stride);
  own
    .setAttribute("position", createInterleavedBufferAttribute(mine, VEC3_SIZE, { offset: 0 }))
    .setAttribute(
      "uv",
      createInterleavedBufferAttribute(mine, VEC2_SIZE, { offset: WOVEN.uvStart }),
    );
  upstream
    .setAttribute("position", new InterleavedBufferAttribute(theirs, VEC3_SIZE, NOTHING))
    .setAttribute("uv", new InterleavedBufferAttribute(theirs, VEC2_SIZE, WOVEN.uvStart));
  return { own, upstream };
};

const addSpans = ({ own, upstream }: GeometryTwins, shape: Shape): GeometryTwins => {
  if (shape.isIndexed) {
    own.setIndex([...shape.indices]);
    upstream.setIndex([...shape.indices]);
  }
  if (shape.hasGroups) {
    own.addGroup(NOTHING, VEC3_SIZE).addGroup(VEC3_SIZE, VEC3_SIZE, WHOLE);
    upstream.addGroup(NOTHING, VEC3_SIZE);
    upstream.addGroup(VEC3_SIZE, VEC3_SIZE, WHOLE);
  }
  return { own, upstream };
};

const buildPair = (shape: Shape): GeometryTwins => {
  const bare = { own: ownGeometry(shape), upstream: upstreamGeometry(shape) };
  if (shape.isWoven) {
    return addSpans(fillWoven(bare, shape), shape);
  }
  return addSpans(fillPlain(bare, shape), shape);
};

const turned = ({ x, y, depth }: Operation): ReturnType<typeof quatFromEuler> =>
  quatFromEuler({ x, y, zz: depth, order: "XYZ" });

/** @hime5 effect-three.test.geometry-parity.operations */
const OPERATIONS: Readonly<Record<string, (pair: GeometryTwins, operation: Operation) => void>> = {
  matrix: ({ own, upstream }, operation) => {
    const { x, y, depth, size } = operation;
    const matrix = mat4Compose(vec3(x, y, depth), turned(operation), vec3(size, WHOLE, size));
    own.applyMatrix4(matrix);
    upstream.applyMatrix4(new Matrix4().fromArray(matrix));
  },
  quaternion: ({ own, upstream }, operation) => {
    const quaternion = turned(operation);
    own.applyQuaternion(quaternion);
    upstream.applyQuaternion(
      new Quaternion(quaternion.x, quaternion.y, quaternion.zz, quaternion.ww),
    );
  },
  turnEach: ({ own, upstream }, { x, y, depth }) => {
    own.rotateX(x).rotateY(y).rotateZ(depth);
    upstream.rotateX(x).rotateY(y).rotateZ(depth);
  },
  move: ({ own, upstream }, { x, y, depth }) => {
    own.translate(x, y, depth);
    upstream.translate(x, y, depth);
  },
  resize: ({ own, upstream }, { size }) => {
    own.scale(size, size, WHOLE);
    upstream.scale(size, size, WHOLE);
  },
  look: ({ own, upstream }, { x, y, depth }) => {
    own.lookAt(vec3(x, y, depth));
    upstream.lookAt(new Vector3(x, y, depth));
  },
  center: ({ own, upstream }) => {
    own.center();
    upstream.center();
  },
  normals: ({ own, upstream }) => {
    own.computeVertexNormals();
    upstream.computeVertexNormals();
  },
  unitNormals: ({ own, upstream }) => {
    if (upstream.hasAttribute("normal")) {
      own.normalizeNormals();
      upstream.normalizeNormals();
    }
  },
  tangents: ({ own, upstream }) => {
    if (Predicate.isNotNull(upstream.index) && upstream.hasAttribute("normal")) {
      own.computeTangents();
      upstream.computeTangents();
    }
  },
  box: ({ own, upstream }) => {
    own.computeBoundingBox();
    upstream.computeBoundingBox();
  },
  sphere: ({ own, upstream }) => {
    own.computeBoundingSphere();
    upstream.computeBoundingSphere();
  },
  range: ({ own, upstream }, { size }) => {
    own.setDrawRange(Math.trunc(size), Number.POSITIVE_INFINITY);
    upstream.setDrawRange(Math.trunc(size), Number.POSITIVE_INFINITY);
  },
  points: ({ own, upstream }, { x, y, depth }) => {
    own.setFromPoints([vec3(x, y, depth), vec3(y, x, depth)]);
    upstream.setFromPoints([new Vector3(x, y, depth), new Vector3(y, x, depth)]);
  },
};

const isSharedName = (name: string): boolean => !UNSHARED_NAMES.has(name);

const leavesOf = (value: unknown): readonly unknown[] => {
  if (EffArray.isArray(value)) {
    return [value.length, ...EffArray.flatMap(leavesOf)(value)];
  }
  if (!Predicate.isObject(value)) {
    return [value];
  }
  const names = pipe(EffRecord.keys(value), EffArray.filter(isSharedName));
  const ordered = EffArray.sortWith(names, (name) => name, Order.String);
  const entryLeaves = (name: string): readonly unknown[] => {
    const inner = value[name];
    if (KEYED_NAMES.has(name) && Predicate.isObject(inner)) {
      return leavesOf(EffRecord.values(inner));
    }
    if (Predicate.isUndefined(inner) || (name === "data" && Predicate.isString(inner))) {
      return [];
    }
    return [name, ...leavesOf(inner)];
  };
  return EffArray.flatMap(entryLeaves)(ordered);
};

const ownBounds = ({ own }: GeometryTwins): readonly unknown[] => [
  Option.match(own.boundingBox, {
    onNone: () => "none",
    onSome: ({ min, max }) => [min.x, min.y, min.zz, max.x, max.y, max.zz],
  }),
  Option.match(own.boundingSphere, {
    onNone: () => "none",
    onSome: ({ center, radius }) => [center.x, center.y, center.zz, radius],
  }),
  [own.drawRange.start, own.drawRange.count],
];

const upstreamBounds = ({ upstream }: GeometryTwins): readonly unknown[] => [
  Option.match(Option.fromNullOr(upstream.boundingBox), {
    onNone: () => "none",
    onSome: ({ min, max }) => [...min, ...max],
  }),
  Option.match(Option.fromNullOr(upstream.boundingSphere), {
    onNone: () => "none",
    onSome: ({ center, radius }) => [...center, radius],
  }),
  [upstream.drawRange.start, upstream.drawRange.count],
];

const isClose = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    const room = GEOMETRY_PLAN.tolerance * Math.max(Math.abs(upstream), WHOLE);
    return Object.is(own, upstream) || Math.abs(own - upstream) <= room;
  }
  return own === upstream;
};

const isSameLeaves = (own: unknown, upstream: unknown): boolean => {
  const mine = leavesOf(own);
  const theirs = leavesOf(upstream);
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every((value, at) => isClose(mine[at], value)),
    )
  );
};

const wordsAsFloats = (value: unknown): unknown => {
  if (!Predicate.isObject(value) || !Predicate.isObject(value["data"])) {
    return value;
  }
  const { arrayBuffers, ...data } = value["data"];
  if (!Predicate.isObject(arrayBuffers)) {
    return value;
  }
  const floats = EffArray.map(EffRecord.values(arrayBuffers), (words) => {
    if (!EffArray.isArray(words)) {
      return [];
    }
    return [...new Float32Array(Uint32Array.from(words, Number).buffer)];
  });
  return { ...value, data: { ...data, floats } };
};

const isSamePair = (pair: GeometryTwins): boolean =>
  isSameLeaves(wordsAsFloats(pair.own.toJson()), wordsAsFloats(pair.upstream.toJSON())) &&
  isSameLeaves(ownBounds(pair), upstreamBounds(pair));

const derive = ({ own, upstream }: GeometryTwins, isIndexed: boolean): readonly GeometryTwins[] => {
  const cloned = { own: own.clone(), upstream: upstream.clone() };
  if (isIndexed) {
    return [cloned, { own: own.toNonIndexed(), upstream: upstream.toNonIndexed() }];
  }
  return [cloned];
};

/** @hime5 effect-three.test.geometry-parity.step */
const step = integer({ min: -GEOMETRY_PLAN.reach, max: GEOMETRY_PLAN.reach }).map(
  (value) => value / GEOMETRY_PLAN.grain,
);

/** @hime5 effect-three.test.geometry-parity.shape */
const shape = record({
  positions: array(step, {
    minLength: GEOMETRY_PLAN.coordinates,
    maxLength: GEOMETRY_PLAN.coordinates,
  }),
  indices: array(integer({ min: 0, max: GEOMETRY_PLAN.lastCorner }), {
    minLength: GEOMETRY_PLAN.corners,
    maxLength: GEOMETRY_PLAN.corners,
  }),
  isIndexed: boolean(),
  isInstanced: boolean(),
  isWoven: boolean(),
  hasMorph: boolean(),
  isRelative: boolean(),
  hasGroups: boolean(),
  hasFlatUvs: boolean(),
});

/** @hime5 effect-three.test.geometry-parity.operation-list */
const operations = array(
  record({
    kind: constantFrom(
      "matrix",
      "quaternion",
      "turnEach",
      "move",
      "resize",
      "look",
      "center",
      "normals",
      "normals",
      "unitNormals",
      "tangents",
      "tangents",
      "box",
      "sphere",
      "range",
      "points",
    ),
    x: step,
    y: step,
    depth: step,
    size: integer({ min: GEOMETRY_PLAN.smallest, max: GEOMETRY_PLAN.largest }).map(
      (value) => value / GEOMETRY_PLAN.grain,
    ),
  }),
  { minLength: 1, maxLength: GEOMETRY_PLAN.operations },
);

oracleProperty({
  id: "effect-three.spatial.geometry-changes-like-three",
  owns: [
    "src/buffer-geometry/mutable-geometry.ts#MutableBufferGeometryImpl",
    "src/buffer-geometry/instanced-geometry.ts#createInstancedBufferGeometry",
    "src/buffer-geometry/geometry-record.ts#geometryRecord",
  ],
  law: {
    statement:
      "Moving, turning, measuring, shading, cloning, unindexing and recording a geometry gives the same numbers as in three.",
    authority: "three@0.188.0 BufferGeometry and InstancedBufferGeometry",
    limits:
      "Nine corners, one morph target and up to ten operations; single precision values allow a relative gap of 0.002.",
  },
  histories: {
    arbitrary: record({ shape, operations }),
    runs: GEOMETRY_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    const pair = buildPair(plan.shape);
    observe("start", isSamePair(pair));
    for (const [index, operation] of plan.operations.entries()) {
      const apply = Option.fromUndefinedOr(OPERATIONS[operation.kind]);
      if (Option.isSome(apply)) {
        apply.value(pair, operation);
      }
      observe(`${index} ${operation.kind}`, isSamePair(pair));
    }
    for (const [index, derived] of derive(pair, plan.shape.isIndexed).entries()) {
      observe(`derived ${index}`, isSamePair(derived));
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three geometry", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
