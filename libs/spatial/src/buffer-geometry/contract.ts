import type { Option } from "effect";

import type {
  AttributeRecord,
  AttributeView,
  BufferAttribute,
  BufferAttributeInput,
  InterleavedRecord,
  MutableBufferAttribute,
} from "#/buffers/index.ts";
import type { EventDispatcher } from "#/event-dispatcher.ts";
import type {
  Box3,
  Mat4Like,
  MutableBox3,
  MutableSphere,
  Quat,
  Sphere,
  Vec3,
} from "#/math-types.ts";

export type { Mat4Like, MutableBox3, MutableSphere } from "#/math-types.ts";

/** @hime5 effect-three.types.draw-range */
export interface DrawRange {
  readonly start: number;
  readonly count: number;
}

/** @hime5 effect-three.types.geometry-group */
export interface GeometryGroup {
  readonly start: number;
  readonly count: number;
  readonly materialIndex: number;
}

/** @hime5 effect-three.types.morph-attributes */
export type MorphAttributes = Readonly<Record<string, readonly BufferAttribute[]>>;

/** @hime5 effect-three.types.buffer-geometry */
export interface BufferGeometry {
  readonly attributes: Readonly<Record<string, BufferAttribute>>;
  readonly extraAttributes?: Readonly<Record<string, BufferAttribute>>;
  readonly morphAttributes?: MorphAttributes;
  readonly morphTargetsRelative?: boolean;
  readonly index: Option.Option<BufferAttribute>;
  readonly groups: readonly GeometryGroup[];
  readonly drawRange?: DrawRange;
  readonly instanceCount?: number;
  readonly boundingBox: Option.Option<Box3>;
  readonly boundingSphere: Option.Option<Sphere>;
}

/** @hime5 effect-three.types.index-input */
export type IndexInput = BufferAttributeInput | readonly number[];

/** @hime5 effect-three.types.mutable-draw-range */
export interface MutableDrawRange {
  start: number;
  count: number;
}

/** @hime5 effect-three.types.geometry-handle-init */
export interface GeometryHandleInit {
  readonly attributes?: Readonly<Record<string, BufferAttributeInput>>;
  readonly extraAttributes?: Readonly<Record<string, BufferAttributeInput>>;
  readonly morphAttributes?: Readonly<Record<string, readonly BufferAttributeInput[]>>;
  readonly morphTargetsRelative?: boolean;
  readonly index?: Option.Option<BufferAttributeInput> | IndexInput;
  readonly groups?: readonly GeometryGroup[];
  readonly drawRange?: DrawRange;
  readonly instanceCount?: number;
  readonly boundingBox?: Option.Option<Box3>;
  readonly boundingSphere?: Option.Option<Sphere>;
}

/** @hime5 effect-three.types.buffer-geometry-ref */
export interface BufferGeometryRef {
  readonly getHandle: () => MutableBufferGeometry;
  readonly toDescriptor: () => BufferGeometry;
}

/** @hime5 effect-three.types.buffer-geometry-input */
export type BufferGeometryInput = BufferGeometryRef | GeometryHandleInit;

/** @hime5 effect-three.types.point-input */
export type PointInput = Readonly<{ x: number; y: number; zz?: number }>;

/** @hime5 effect-three.types.geometry-event */
export interface GeometryEvent {
  readonly type: string;
}

/** @hime5 effect-three.types.group-record */
export interface GroupRecord {
  readonly start: number;
  readonly count: number | null;
  readonly materialIndex: number;
}

/** @hime5 effect-three.types.geometry-record-data */
export interface GeometryRecordData {
  readonly attributes: Readonly<Record<string, AttributeRecord>>;
  readonly index?: Readonly<{ type: string; array: readonly number[] }>;
  readonly morphAttributes?: Readonly<Record<string, readonly AttributeRecord[]>>;
  readonly morphTargetsRelative?: boolean;
  readonly groups?: readonly GroupRecord[];
  readonly boundingSphere?: Readonly<{
    center: readonly [number, number, number];
    radius: number;
  }>;
  readonly interleavedBuffers?: Readonly<Record<string, InterleavedRecord>>;
  readonly arrayBuffers?: Readonly<Record<string, readonly number[]>>;
}

/** @hime5 effect-three.types.geometry-record */
export interface GeometryRecord {
  readonly metadata: Readonly<{ version: number; type: string; generator: string }>;
  readonly uuid: string;
  readonly type: string;
  readonly name: string;
  readonly userData?: Readonly<Record<string, unknown>>;
  readonly data: GeometryRecordData;
  readonly instanceCount?: number;
  readonly isInstancedBufferGeometry?: boolean;
}

/** @hime5 effect-three.types.mutable-buffer-geometry */
export interface MutableBufferGeometry
  extends BufferGeometryRef, EventDispatcher<GeometryEvent, MutableBufferGeometry> {
  name: string;
  uuid: string;
  readonly type: string;
  userData: Readonly<Record<string, unknown>>;
  readonly attributes: Readonly<Record<string, MutableBufferAttribute>>;
  readonly extraAttributes: Readonly<Record<string, MutableBufferAttribute>>;
  readonly morphAttributes: Record<string, readonly MutableBufferAttribute[]>;
  morphTargetsRelative: boolean;
  readonly index: Option.Option<MutableBufferAttribute>;
  readonly groups: readonly GeometryGroup[];
  readonly drawRange: MutableDrawRange;
  instanceCount: number;
  boundingBox: Option.Option<MutableBox3>;
  boundingSphere: Option.Option<MutableSphere>;
  readonly disposed: boolean;
  readonly setAttribute: (name: string, attr: BufferAttributeInput) => MutableBufferGeometry;
  readonly getAttribute: (name: string) => Option.Option<MutableBufferAttribute>;
  readonly hasAttribute: (name: string) => boolean;
  readonly deleteAttribute: (name: string) => MutableBufferGeometry;
  readonly setIndex: (
    index: IndexInput | Option.Option<BufferAttributeInput>,
  ) => MutableBufferGeometry;
  readonly getIndex: () => Option.Option<MutableBufferAttribute>;
  readonly setDrawRange: (start: number, count: number) => MutableBufferGeometry;
  readonly addGroup: (
    start: number,
    count: number,
    materialIndex?: number,
  ) => MutableBufferGeometry;
  readonly clearGroups: () => MutableBufferGeometry;
  readonly setFromPoints: (points: readonly PointInput[]) => MutableBufferGeometry;
  readonly computeBoundingBox: () => MutableBox3;
  readonly computeBoundingSphere: () => MutableSphere;
  readonly computeVertexNormals: () => MutableBufferGeometry;
  readonly computeTangents: () => MutableBufferGeometry;
  readonly normalizeNormals: () => MutableBufferGeometry;
  readonly applyMatrix4: (mat: Mat4Like) => MutableBufferGeometry;
  readonly applyQuaternion: (quaternion: Quat) => MutableBufferGeometry;
  readonly rotateX: (rad: number) => MutableBufferGeometry;
  readonly rotateY: (rad: number) => MutableBufferGeometry;
  readonly rotateZ: (rad: number) => MutableBufferGeometry;
  readonly translate: (x: number, y: number, zz: number) => MutableBufferGeometry;
  readonly scale: (x: number, y: number, zz: number) => MutableBufferGeometry;
  readonly lookAt: (target: Vec3) => MutableBufferGeometry;
  readonly center: () => MutableBufferGeometry;
  readonly toNonIndexed: () => MutableBufferGeometry;
  readonly copy: (source: GeometryView) => MutableBufferGeometry;
  readonly clone: () => MutableBufferGeometry;
  readonly toJson: () => GeometryRecord;
  readonly dispose: () => void;
}

/** @hime5 effect-three.types.geometry-view */
export interface GeometryView extends Pick<
  MutableBufferGeometry,
  "getAttribute" | "setAttribute" | "getHandle"
> {
  readonly name: string;
  readonly uuid: string;
  readonly type: string;
  readonly userData: Readonly<Record<string, unknown>>;
  readonly attributes: Readonly<Record<string, AttributeView>>;
  readonly morphAttributes: Readonly<Record<string, readonly AttributeView[]>>;
  readonly morphTargetsRelative: boolean;
  readonly index: Option.Option<AttributeView>;
  readonly groups: readonly GeometryGroup[];
  readonly drawRange: DrawRange;
  readonly instanceCount: number;
  readonly boundingBox: Option.Option<Box3>;
  readonly boundingSphere: Option.Option<Sphere>;
}
