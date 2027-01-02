import { NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { createBufferPool } from "#/buffers/index.ts";
import type { AttributeRecord, AttributeView, BufferPool } from "#/buffers/index.ts";

import type {
  GeometryGroup,
  GeometryRecord,
  GeometryRecordData,
  GeometryView,
} from "./contract.ts";

/** @hime5 effect-three.buffer-geometry.record-version */
const RECORD_VERSION = 4.7;

const morphRecords = (
  geometry: GeometryView,
  pool: BufferPool,
): Pick<GeometryRecordData, "morphAttributes" | "morphTargetsRelative"> => {
  const morphs: Record<string, readonly AttributeRecord[]> = {};
  for (const [name, targets] of EffRecord.toEntries(geometry.morphAttributes)) {
    if (targets.length > NO_ITEMS) {
      morphs[name] = EffArray.map((target: AttributeView) => target.toJson(pool))(targets);
    }
  }
  if (EffRecord.isEmptyRecord(morphs)) {
    return {};
  }
  return { morphAttributes: morphs, morphTargetsRelative: geometry.morphTargetsRelative };
};

const indexRecord = ({ index }: GeometryView): Pick<GeometryRecordData, "index"> =>
  Option.match(index, {
    onNone: () => ({}),
    onSome: ({ array }) => ({ index: { type: array[Symbol.toStringTag], array: [...array] } }),
  });

const sphereRecord = ({
  boundingSphere,
}: GeometryView): Pick<GeometryRecordData, "boundingSphere"> =>
  Option.match(boundingSphere, {
    onNone: () => ({}),
    onSome: ({ center, radius }) => ({
      boundingSphere: { radius, center: [center.x, center.y, center.zz] },
    }),
  });

const finiteCount = (count: number): Option.Option<number> =>
  Option.some(count).pipe(Option.filter((corners) => Number.isFinite(corners)));

const groupRecord = ({ groups }: GeometryView): Pick<GeometryRecordData, "groups"> => {
  if (groups.length === NO_ITEMS) {
    return {};
  }
  return {
    groups: EffArray.map(({ start, count, materialIndex }: GeometryGroup) => ({
      start,
      count: Option.getOrNull(finiteCount(count)),
      materialIndex,
    }))(groups),
  };
};

const poolRecord = (
  pool: BufferPool,
): Pick<GeometryRecordData, "interleavedBuffers" | "arrayBuffers"> => {
  const interleavedBuffers = pool.records();
  if (EffRecord.isEmptyReadonlyRecord(interleavedBuffers)) {
    return {};
  }
  return { interleavedBuffers, arrayBuffers: pool.words() };
};

const recordData = (geometry: GeometryView): GeometryRecordData => {
  const pool = createBufferPool();
  const attributes = EffRecord.map((attribute: AttributeView) => attribute.toJson(pool))(
    geometry.attributes,
  );
  return {
    attributes,
    ...indexRecord(geometry),
    ...morphRecords(geometry, pool),
    ...groupRecord(geometry),
    ...sphereRecord(geometry),
    ...poolRecord(pool),
  };
};

export const geometryRecord = (geometry: GeometryView): GeometryRecord => {
  const record: GeometryRecord = {
    metadata: {
      version: RECORD_VERSION,
      type: "BufferGeometry",
      generator: "BufferGeometry.toJSON",
    },
    uuid: geometry.uuid,
    type: geometry.type,
    name: geometry.name,
    data: recordData(geometry),
  };
  if (EffRecord.isEmptyReadonlyRecord(geometry.userData)) {
    return record;
  }
  return { ...record, userData: geometry.userData };
};
