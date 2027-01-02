import { createVec3, mat3NormalMatrix } from "@effect-three/math/math";
import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";

import { createBufferPool } from "#/buffers/index.ts";
import type {
  AttributeView,
  BufferAttributeInput,
  MutableBufferAttribute,
} from "#/buffers/index.ts";
import { createEventDispatcher } from "#/events/index.ts";

import type {
  BufferGeometry,
  GeometryEvent,
  GeometryGroup,
  GeometryHandleInit,
  GeometryRecord,
  GeometryView,
  IndexInput,
  Mat4Like,
  MutableBox3,
  MutableBufferGeometry,
  MutableDrawRange,
  MutableSphere,
  PointInput,
} from "./contract.ts";
import { geometryRecord } from "./geometry-record.ts";
import {
  attributeFromIndex,
  attributeFromPoints,
  ensureMutableAttribute,
  expandAttribute,
  toMatrix,
} from "./inputs.ts";
import { MovableGeometry } from "./movable-geometry.ts";
import {
  addTangents,
  addVertexNormals,
  measureBox,
  measureSphere,
  normalizeNormals,
} from "./surfaces.ts";

/** @hime5 effect-three.geometry.mutable-geometry.standard-attrs */
const STANDARD_ATTR_NAMES: ReadonlySet<string> = new Set(["position", "normal", "uv"]);

/** @hime5 effect-three.buffer-geometry.named-attributes */
type NamedAttributes = Readonly<Record<string, MutableBufferAttribute>>;

/** @hime5 effect-three.buffer-geometry.morph-targets */
type MorphTargets = Record<string, readonly MutableBufferAttribute[]>;

type GeometryEvents = ReturnType<
  typeof createEventDispatcher<GeometryEvent, MutableBufferGeometry>
>;

const isExtra = (_attribute: AttributeView, name: string): boolean =>
  !STANDARD_ATTR_NAMES.has(name);

const describeAll = EffRecord.map((attribute: AttributeView) => attribute.toDescriptor());

const describeEach = EffArray.map((attribute: AttributeView) => attribute.toDescriptor());

const wrapTargets = EffArray.map(ensureMutableAttribute);

const mapMorphs = (
  morphs: Readonly<Record<string, readonly AttributeView[]>>,
  change: (attribute: AttributeView) => MutableBufferAttribute,
): MorphTargets => EffRecord.map(EffArray.map(change))(morphs);

export class MutableBufferGeometryImpl extends MovableGeometry implements MutableBufferGeometry {
  public name = "";
  public readonly type: string = "BufferGeometry";
  public userData: Record<string, unknown> = {};
  readonly #attributes = new Map<string, MutableBufferAttribute>();
  #index: Option.Option<MutableBufferAttribute> = Option.none();
  readonly #groups: GeometryGroup[] = [];
  public morphAttributes: MorphTargets = {};
  public morphTargetsRelative: boolean;
  public readonly drawRange: MutableDrawRange;
  public instanceCount: number;
  #disposed = false;
  readonly #events: GeometryEvents = createEventDispatcher(this);
  public readonly addEventListener = this.#events.addEventListener;
  public readonly hasEventListener = this.#events.hasEventListener;
  public readonly removeEventListener = this.#events.removeEventListener;
  public readonly dispatchEvent = this.#events.dispatchEvent;

  public constructor(init: GeometryHandleInit) {
    super();
    const { start, count } = init.drawRange ?? { start: 0, count: Number.POSITIVE_INFINITY };
    this.drawRange = { start, count };
    this.instanceCount = init.instanceCount ?? Number.POSITIVE_INFINITY;
    this.morphTargetsRelative = init.morphTargetsRelative ?? false;
    this.morphAttributes = EffRecord.map(wrapTargets)(init.morphAttributes ?? {});
    this.#adoptAttributes({ ...init.attributes, ...init.extraAttributes });
    this.setIndex(init.index ?? Option.none());
    this.#groups.push(...(init.groups ?? []));
    this.adoptBounds(init);
  }

  #adoptAttributes(source: Readonly<Record<string, BufferAttributeInput>>): void {
    this.#attributes.clear();
    for (const [name, attribute] of EffRecord.toEntries(source)) {
      this.setAttribute(name, attribute);
    }
  }

  public get attributes(): NamedAttributes {
    return EffRecord.fromEntries(this.#attributes);
  }

  public get extraAttributes(): NamedAttributes {
    return pipe(this.attributes, EffRecord.filter(isExtra));
  }

  public get index(): Option.Option<MutableBufferAttribute> {
    return this.#index;
  }

  public get groups(): readonly GeometryGroup[] {
    return this.#groups;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setAttribute(name: string, attr: BufferAttributeInput): this {
    this.#attributes.set(name, ensureMutableAttribute(attr));
    return this;
  }

  public getAttribute(name: string): Option.Option<MutableBufferAttribute> {
    return Option.fromUndefinedOr(this.#attributes.get(name));
  }

  public hasAttribute(name: string): boolean {
    return this.#attributes.has(name);
  }

  public deleteAttribute(name: string): this {
    this.#attributes.delete(name);
    return this;
  }

  public setIndex(index: IndexInput | Option.Option<BufferAttributeInput>): this {
    this.#index = attributeFromIndex(index);
    return this;
  }

  public getIndex(): Option.Option<MutableBufferAttribute> {
    return this.#index;
  }

  public setDrawRange(start: number, count: number): this {
    this.drawRange.start = start;
    this.drawRange.count = count;
    return this;
  }

  public addGroup(start: number, count: number, materialIndex = NOTHING): this {
    this.#groups.push({ start, count, materialIndex });
    return this;
  }

  public clearGroups(): this {
    this.#groups.length = NOTHING;
    return this;
  }

  public setFromPoints(points: readonly PointInput[]): this {
    return this.setAttribute(
      "position",
      attributeFromPoints(points, this.getAttribute("position")),
    );
  }

  public computeBoundingBox(): MutableBox3 {
    const box = measureBox(this);
    this.boundingBox = Option.some(box);
    return box;
  }

  public computeBoundingSphere(): MutableSphere {
    const sphere = measureSphere(this);
    this.boundingSphere = Option.some(sphere);
    return sphere;
  }

  public computeVertexNormals(): this {
    addVertexNormals(this);
    return this;
  }

  public computeTangents(): this {
    addTangents(this);
    return this;
  }

  public normalizeNormals(): this {
    normalizeNormals(this);
    return this;
  }

  #transform(name: string, change: (attribute: AttributeView) => unknown): void {
    const attribute = this.#attributes.get(name);
    if (Predicate.isNotUndefined(attribute)) {
      change(attribute);
      attribute.needsUpdate = true;
    }
  }

  public applyMatrix4(mat: Mat4Like): this {
    const matrix = toMatrix(mat);
    this.#transform("position", (attribute) => attribute.applyMatrix4(matrix));
    this.#transform("normal", (attribute) => attribute.applyNormalMatrix(mat3NormalMatrix(matrix)));
    this.#transform("tangent", (attribute) => attribute.transformDirection(matrix));
    if (Option.isSome(this.boundingBox)) {
      this.computeBoundingBox();
    }
    if (Option.isSome(this.boundingSphere)) {
      this.computeBoundingSphere();
    }
    return this;
  }

  public center(): this {
    const middle = this.computeBoundingBox().getCenter(createVec3());
    return this.translate(-middle.x, -middle.y, -middle.zz);
  }

  public toNonIndexed(): MutableBufferGeometry {
    const index = this.#index;
    if (Option.isNone(index)) {
      return this;
    }
    const corners = index.value.array;
    const expand = (attribute: AttributeView): MutableBufferAttribute =>
      expandAttribute(attribute, corners);
    return new MutableBufferGeometryImpl({
      attributes: EffRecord.map(expand)(this.attributes),
      morphAttributes: mapMorphs(this.morphAttributes, expand),
      morphTargetsRelative: this.morphTargetsRelative,
      groups: this.#groups,
    });
  }

  public copy(source: GeometryView): this {
    const pool = createBufferPool();
    const cloneOf = (attribute: AttributeView): MutableBufferAttribute => attribute.clone(pool);
    this.name = source.name;
    this.userData = source.userData;
    this.#adoptAttributes(EffRecord.map(cloneOf)(source.attributes));
    this.#index = source.index.pipe(Option.map(cloneOf));
    this.morphAttributes = mapMorphs(source.morphAttributes, cloneOf);
    this.morphTargetsRelative = source.morphTargetsRelative;
    this.#groups.splice(NOTHING, this.#groups.length, ...source.groups);
    return this.#adoptSpans(source);
  }

  #adoptSpans(source: GeometryView): this {
    this.adoptBounds(source);
    this.instanceCount = source.instanceCount;
    return this.setDrawRange(source.drawRange.start, source.drawRange.count);
  }

  public clone(): MutableBufferGeometry {
    return new MutableBufferGeometryImpl({}).copy(this);
  }

  public toJson(): GeometryRecord {
    return geometryRecord(this);
  }

  public dispose(): void {
    this.#disposed = true;
    this.dispatchEvent({ type: "dispose" });
  }

  public getHandle(): MutableBufferGeometry {
    return this;
  }

  public toDescriptor(): BufferGeometry {
    return {
      attributes: describeAll(this.attributes),
      extraAttributes: describeAll(this.extraAttributes),
      morphAttributes: EffRecord.map(describeEach)(this.morphAttributes),
      morphTargetsRelative: this.morphTargetsRelative,
      index: this.#index.pipe(Option.map((index) => index.toDescriptor())),
      groups: [...this.#groups],
      drawRange: { ...this.drawRange },
      instanceCount: this.instanceCount,
      boundingBox: this.boundingBox.pipe(Option.map((box) => box.toImmutable())),
      boundingSphere: this.boundingSphere.pipe(Option.map((sphere) => sphere.toImmutable())),
    };
  }
}

export const createBufferGeometryHandle = (init: GeometryHandleInit = {}): MutableBufferGeometry =>
  new MutableBufferGeometryImpl(init);
