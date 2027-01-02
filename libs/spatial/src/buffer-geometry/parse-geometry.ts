import { sphere, vec3 } from "@effect-three/math/math";
import { LONE_ITEM, NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option, Predicate, Record as EffRecord, Schema } from "effect";

import {
  createBufferAttribute,
  createBufferPool,
  createInstancedBufferAttribute,
  createInstancedInterleavedBuffer,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
  makeArray,
  numberKindOfCode,
  usageOfCode,
} from "#/buffers/index.ts";
import type { MutableBufferAttribute, MutableInterleavedBuffer } from "#/buffers/index.ts";

import type { GeometryGroup, GeometryHandleInit, MutableBufferGeometry } from "./contract.ts";
import { createInstancedBufferGeometry } from "./instanced-geometry.ts";
import { createBufferGeometryHandle } from "./mutable-geometry.ts";

const taggedError = Schema.TaggedError;

export class GeometryFormatError extends taggedError<
  GeometryFormatError,
  { readonly brand: unique symbol }
>()("GeometryFormatError", { reason: Schema.String }) {}

/** @hime5 effect-three.buffer-geometry.parse.array-format */
const ArrayFormatSchema = Schema.Literals([
  "Float16Array",
  "Float32Array",
  "Float64Array",
  "Uint32Array",
  "Uint16Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int32Array",
  "Int16Array",
  "Int8Array",
]);

/** @hime5 effect-three.buffer-geometry.parse.components */
const ComponentsSchema = Schema.Array(Schema.Finite);

/** @hime5 effect-three.buffer-geometry.parse.labels */
const LABELS = {
  name: Schema.optional(Schema.String),
  usage: Schema.optional(Schema.Finite),
  gpuType: Schema.optional(Schema.Finite),
};

/** @hime5 effect-three.buffer-geometry.parse.woven-attribute */
const WovenAttributeSchema = Schema.Struct({
  ...LABELS,
  isInterleavedBufferAttribute: Schema.Literal(true),
  itemSize: Schema.Finite,
  data: Schema.String,
  offset: Schema.Finite,
  normalized: Schema.optional(Schema.Boolean),
});

/** @hime5 effect-three.buffer-geometry.parse.plain-attribute */
const PlainAttributeSchema = Schema.Struct({
  ...LABELS,
  type: ArrayFormatSchema,
  array: ComponentsSchema,
  itemSize: Schema.Finite,
  normalized: Schema.optional(Schema.Boolean),
  isInstancedBufferAttribute: Schema.optional(Schema.Boolean),
  meshPerAttribute: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.buffer-geometry.parse.attribute */
const AttributeSchema = Schema.Union([WovenAttributeSchema, PlainAttributeSchema]);

/** @hime5 effect-three.buffer-geometry.parse.woven-buffer */
const WovenBufferSchema = Schema.Struct({
  uuid: Schema.String,
  buffer: Schema.String,
  type: ArrayFormatSchema,
  stride: Schema.Finite,
  usage: Schema.optional(Schema.Finite),
  isInstancedInterleavedBuffer: Schema.optional(Schema.Boolean),
  meshPerAttribute: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.buffer-geometry.parse.group */
const GroupSchema = Schema.Struct({
  start: Schema.Finite,
  count: Schema.NullOr(Schema.Finite),
  materialIndex: Schema.optional(Schema.Finite),
});

/** @hime5 effect-three.buffer-geometry.parse.groups */
const GroupsSchema = GroupSchema.pipe(Schema.Array, Schema.optional);

/** @hime5 effect-three.buffer-geometry.parse.contents */
const GeometryContentsSchema = Schema.Struct({
  index: Schema.Struct({ type: ArrayFormatSchema, array: ComponentsSchema }).pipe(Schema.optional),
  attributes: Schema.Record(Schema.String, AttributeSchema),
  morphAttributes: Schema.Record(Schema.String, Schema.Array(AttributeSchema)).pipe(
    Schema.optional,
  ),
  morphTargetsRelative: Schema.optional(Schema.Boolean),
  groups: GroupsSchema,
  drawcalls: GroupsSchema,
  offsets: GroupsSchema,
  boundingSphere: Schema.Struct({
    center: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
    radius: Schema.Finite,
  }).pipe(Schema.optional),
  interleavedBuffers: Schema.Record(Schema.String, WovenBufferSchema).pipe(Schema.optional),
  arrayBuffers: Schema.Record(Schema.String, ComponentsSchema).pipe(Schema.optional),
});

/** @hime5 effect-three.buffer-geometry.parse.geometry */
const GeometryJsonSchema = Schema.Struct({
  isInstancedBufferGeometry: Schema.optional(Schema.Boolean),
  instanceCount: Schema.NullOr(Schema.Finite).pipe(Schema.optional),
  name: Schema.optional(Schema.String),
  userData: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optional),
  data: GeometryContentsSchema,
});

type AttributeJson = typeof AttributeSchema.Type;

type GeometryData = typeof GeometryContentsSchema.Type;

/** @hime5 effect-three.buffer-geometry.parse.attribute-reader */
type AttributeReader = (
  json: AttributeJson,
) => Effect.Effect<MutableBufferAttribute, GeometryFormatError>;

const decodeGeometryJson = Schema.decodeUnknownEffect(GeometryJsonSchema);

const entryOf = <TEntry>(
  entries: Readonly<Record<string, TEntry>> | undefined,
  uuid: string,
): Effect.Effect<TEntry, GeometryFormatError> =>
  Effect.fromOption(EffRecord.get(entries ?? {}, uuid)).pipe(
    Effect.mapError(() =>
      GeometryFormatError.make({ reason: `the buffer ${uuid} is not in the file` }),
    ),
  );

const wovenReader = (
  data: GeometryData,
): ((uuid: string) => Effect.Effect<MutableInterleavedBuffer, GeometryFormatError>) => {
  const pool = createBufferPool();
  const bytes = new Map<string, ArrayBuffer>();
  return Effect.fn(function* readWoven(uuid) {
    const json = yield* entryOf(data.interleavedBuffers, uuid);
    const words = yield* entryOf(data.arrayBuffers, json.buffer);
    return pool.copyOf(uuid, () => {
      const shared = bytes.getOrInsertComputed(json.buffer, () => new Uint32Array(words).buffer);
      const array = makeArray(json.type, shared);
      const usage = Option.fromUndefinedOr(json.usage).pipe(Option.flatMap(usageOfCode));
      let made = createInterleavedBuffer(array, json.stride);
      if (json.isInstancedInterleavedBuffer === true) {
        made = createInstancedInterleavedBuffer(array, json.stride, json.meshPerAttribute);
      }
      made.uuid = json.uuid;
      return made.setUsage(Option.getOrElse(usage, () => made.usage));
    });
  });
};

const plainAttribute = (json: typeof PlainAttributeSchema.Type): MutableBufferAttribute => {
  const array = makeArray(json.type, json.array);
  const { itemSize, normalized = false } = json;
  if (json.isInstancedBufferAttribute !== true) {
    return createBufferAttribute(array, itemSize, { normalized });
  }
  if (Predicate.isUndefined(json.meshPerAttribute)) {
    return createInstancedBufferAttribute(array, itemSize, { normalized });
  }
  const { meshPerAttribute } = json;
  return createInstancedBufferAttribute(array, itemSize, { normalized, meshPerAttribute });
};

const labelled = (
  make: () => MutableBufferAttribute,
  { name, usage, gpuType }: AttributeJson,
): MutableBufferAttribute => {
  const attribute = make();
  const knownUsage = Option.fromUndefinedOr(usage).pipe(Option.flatMap(usageOfCode));
  const knownKind = Option.fromUndefinedOr(gpuType).pipe(Option.flatMap(numberKindOfCode));
  attribute.name = name ?? attribute.name;
  attribute.gpuType = Option.getOrElse(knownKind, () => attribute.gpuType);
  return attribute.setUsage(Option.getOrElse(knownUsage, () => attribute.usage));
};

const attributeReader = (data: GeometryData): AttributeReader => {
  const readWoven = wovenReader(data);
  return (json) => {
    if (!("data" in json)) {
      return Effect.succeed(labelled(() => plainAttribute(json), json));
    }
    const { itemSize, offset, normalized = false } = json;
    return readWoven(json.data).pipe(
      Effect.map((buffer) =>
        labelled(
          () => createInterleavedBufferAttribute(buffer, itemSize, { offset, normalized }),
          json,
        ),
      ),
    );
  };
};

const withoutSteps = (json: AttributeJson): AttributeJson => {
  if ("data" in json) {
    return json;
  }
  return { ...json, isInstancedBufferAttribute: false };
};

const groupsOf = ({ groups, drawcalls, offsets }: GeometryData): readonly GeometryGroup[] =>
  EffArray.map(({ start, count, materialIndex = NOTHING }: typeof GroupSchema.Type) => ({
    start,
    count: count ?? Number.POSITIVE_INFINITY,
    materialIndex,
  }))(groups ?? drawcalls ?? offsets ?? []);

const spansOf = (
  data: GeometryData,
): Pick<GeometryHandleInit, "boundingSphere" | "groups" | "index" | "morphTargetsRelative"> => ({
  index: Option.fromUndefinedOr(data.index).pipe(
    Option.map(({ type, array }) => createBufferAttribute(makeArray(type, array), LONE_ITEM)),
  ),
  groups: groupsOf(data),
  morphTargetsRelative: data.morphTargetsRelative ?? false,
  boundingSphere: Option.fromUndefinedOr(data.boundingSphere).pipe(
    Option.map(({ center, radius }) => sphere(vec3(...center), radius)),
  ),
});

const readInit = Effect.fn(function* readInit(data: GeometryData) {
  const read = attributeReader(data);
  const attributes = yield* Effect.all(EffRecord.map(read)(data.attributes), { concurrency: 1 });
  const readTargets = (
    targets: readonly AttributeJson[],
  ): Effect.Effect<readonly MutableBufferAttribute[], GeometryFormatError> =>
    Effect.forEach(targets, (target) => read(withoutSteps(target)), { concurrency: 1 });
  const morphAttributes = yield* Effect.all(
    EffRecord.map(readTargets)(data.morphAttributes ?? {}),
    {
      concurrency: 1,
    },
  );
  return { ...spansOf(data), attributes, morphAttributes };
});

const madeFrom = (
  init: GeometryHandleInit,
  json: typeof GeometryJsonSchema.Type,
): MutableBufferGeometry => {
  if (json.isInstancedBufferGeometry === true) {
    const instanceCount = json.instanceCount ?? Number.POSITIVE_INFINITY;
    return createInstancedBufferGeometry({ ...init, instanceCount });
  }
  return createBufferGeometryHandle(init);
};

export const parseGeometryJson = Effect.fn(function* parseGeometryJson(source: unknown) {
  const json = yield* decodeGeometryJson(source).pipe(
    Effect.mapError((issue) => GeometryFormatError.make({ reason: issue.message })),
  );
  const init = yield* readInit(json.data);
  const geometry = madeFrom(init, json);
  geometry.name = json.name ?? "";
  geometry.userData = json.userData ?? {};
  return geometry;
});
