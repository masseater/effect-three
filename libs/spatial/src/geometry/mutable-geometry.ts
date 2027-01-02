import {
  createBox3,
  createMat4,
  createSphere,
  mat4MakeRotationX,
  mat4MakeRotationY,
  mat4MakeRotationZ,
  mat4MakeTranslation,
} from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option, Predicate, Record as EffRecord } from "effect";

import type {
  BufferAttribute,
  BufferAttributeInput,
  BufferGeometry,
  DrawRange,
  GeometryGroup,
  GeometryHandleInit,
  IndexInput,
  Mat4,
  Mat4Like,
  MutableBox3,
  MutableBufferAttribute,
  MutableBufferGeometry,
  MutableDrawRange,
  MutableSphere,
} from "#/types.ts";

import { applyMatrix4ToGeometry, computeVertexNormals, toNonIndexed } from "./attributes.ts";
import { bufferGeometry, computeBoundingBox, computeBoundingSphere } from "./mesh-helpers.ts";
import { createBufferAttribute, wrapBufferAttribute } from "./mutable-attribute.ts";

/** @hime5 effect-three.geometry.mutable-geometry.standard-attrs */
const STANDARD_ATTR_NAMES: ReadonlySet<string> = new Set(["position", "normal", "uv"]);

const isMutableAttr = (value: BufferAttributeInput): value is MutableBufferAttribute =>
  "addUpdateRange" in value && "version" in value;

const ensureMutableAttr = (input: BufferAttributeInput): MutableBufferAttribute => {
  if (isMutableAttr(input)) {
    return input;
  }
  return wrapBufferAttribute(input);
};

const toMat4Tuple = (mat: Mat4Like): Mat4 => {
  if ("elements" in mat) {
    return createMat4().copy(mat).toImmutable();
  }
  return mat;
};

const normalizeIndexInput = (
  input: IndexInput | Option.Option<BufferAttributeInput>,
): Option.Option<MutableBufferAttribute> => {
  if (Option.isOption(input)) {
    return input.pipe(Option.map((item) => ensureMutableAttr(item)));
  }
  if ("array" in input) {
    return Option.some(ensureMutableAttr(input));
  }
  return Option.some(createBufferAttribute(new Uint32Array(input), WHOLE));
};

const initDrawRange = (range?: DrawRange): MutableDrawRange => {
  if (Predicate.isNotUndefined(range)) {
    return { start: range.start, count: range.count };
  }
  return { start: 0, count: Number.POSITIVE_INFINITY };
};

const collectDescriptors = (
  source: ReadonlyMap<string, MutableBufferAttribute>,
): Readonly<Record<string, BufferAttribute>> => {
  const out: Record<string, BufferAttribute> = {};
  for (const [name, attr] of source) {
    out[name] = attr.toDescriptor();
  }
  return out;
};

class MutableBufferGeometryImpl implements MutableBufferGeometry {
  readonly #attributes = new Map<string, MutableBufferAttribute>();
  readonly #extraAttributes = new Map<string, MutableBufferAttribute>();
  #index: Option.Option<MutableBufferAttribute> = Option.none();
  readonly #groups: GeometryGroup[] = [];
  public readonly drawRange: MutableDrawRange;
  public instanceCount: number;
  public boundingBox: Option.Option<MutableBox3> = Option.none();
  public boundingSphere: Option.Option<MutableSphere> = Option.none();
  #disposed = false;

  public constructor(init: GeometryHandleInit) {
    this.drawRange = initDrawRange(init.drawRange);
    this.instanceCount = init.instanceCount ?? Number.POSITIVE_INFINITY;
    this.#initFromOptions(init);
  }

  #initFromOptions(init: GeometryHandleInit): void {
    if (Predicate.isNotUndefined(init.attributes)) {
      this.#loadAttrRecord(init.attributes);
    }
    if (Predicate.isNotUndefined(init.extraAttributes)) {
      this.#loadAttrRecord(init.extraAttributes);
    }
    if (Predicate.isNotUndefined(init.index)) {
      this.#index = normalizeIndexInput(init.index);
    }
    if (Predicate.isNotUndefined(init.groups)) {
      this.#groups.push(...init.groups);
    }
    this.#loadInitialBounds(init);
  }

  #loadAttrRecord(record: Readonly<Record<string, BufferAttributeInput>>): void {
    for (const [name, attr] of EffRecord.toEntries(record)) {
      this.setAttribute(name, attr);
    }
  }

  #loadInitialBounds(init: GeometryHandleInit): void {
    if (Predicate.isNotUndefined(init.boundingBox) && Option.isSome(init.boundingBox)) {
      this.boundingBox = Option.some(
        createBox3(init.boundingBox.value.min, init.boundingBox.value.max),
      );
    }
    if (Predicate.isNotUndefined(init.boundingSphere) && Option.isSome(init.boundingSphere)) {
      this.boundingSphere = Option.some(
        createSphere(init.boundingSphere.value.center, init.boundingSphere.value.radius),
      );
    }
  }

  public get attributes(): Readonly<Record<string, MutableBufferAttribute>> {
    return EffRecord.fromEntries(this.#attributes);
  }

  public get extraAttributes(): Readonly<Record<string, MutableBufferAttribute>> {
    return EffRecord.fromEntries(this.#extraAttributes);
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

  public setAttribute(name: string, attr: BufferAttributeInput): MutableBufferGeometry {
    const wrapped = ensureMutableAttr(attr);
    this.#attributes.set(name, wrapped);
    if (!STANDARD_ATTR_NAMES.has(name)) {
      this.#extraAttributes.set(name, wrapped);
    }
    return this;
  }

  public getAttribute(name: string): Option.Option<MutableBufferAttribute> {
    return Option.fromUndefinedOr(this.#attributes.get(name));
  }

  public hasAttribute(name: string): boolean {
    return this.#attributes.has(name);
  }

  public deleteAttribute(name: string): MutableBufferGeometry {
    this.#attributes.delete(name);
    this.#extraAttributes.delete(name);
    return this;
  }

  public setIndex(index: IndexInput | Option.Option<BufferAttributeInput>): MutableBufferGeometry {
    this.#index = normalizeIndexInput(index);
    return this;
  }

  public getIndex(): Option.Option<MutableBufferAttribute> {
    return this.#index;
  }

  public setDrawRange(start: number, count: number): MutableBufferGeometry {
    this.drawRange.start = start;
    this.drawRange.count = count;
    return this;
  }

  public addGroup(start: number, count: number, materialIndex = NOTHING): MutableBufferGeometry {
    this.#groups.push({ start, count, materialIndex });
    return this;
  }

  public clearGroups(): MutableBufferGeometry {
    this.#groups.length = NOTHING;
    return this;
  }

  public computeBoundingBox(): MutableBox3 {
    const box = computeBoundingBox(this.toDescriptor());
    const handle = createBox3(box.min, box.max);
    this.boundingBox = Option.some(handle);
    return handle;
  }

  public computeBoundingSphere(): MutableSphere {
    const sph = computeBoundingSphere(this.toDescriptor());
    const handle = createSphere(sph.center, sph.radius);
    this.boundingSphere = Option.some(handle);
    return handle;
  }

  public computeVertexNormals(): MutableBufferGeometry {
    const updated = computeVertexNormals(this.toDescriptor());
    const normalAttr = updated.attributes["normal"];
    if (Predicate.isNotUndefined(normalAttr)) {
      this.setAttribute("normal", normalAttr);
    }
    return this;
  }

  #replaceFromDescriptor(desc: BufferGeometry): MutableBufferGeometry {
    this.#attributes.clear();
    this.#extraAttributes.clear();
    this.#loadAttrRecord(desc.attributes);
    this.#index = desc.index.pipe(Option.map((item) => ensureMutableAttr(item)));
    this.boundingBox = desc.boundingBox.pipe(Option.map((box) => createBox3(box.min, box.max)));
    this.boundingSphere = desc.boundingSphere.pipe(
      Option.map((sph) => createSphere(sph.center, sph.radius)),
    );
    return this;
  }

  public applyMatrix4(mat: Mat4Like): MutableBufferGeometry {
    return this.#replaceFromDescriptor(
      applyMatrix4ToGeometry(this.toDescriptor(), toMat4Tuple(mat)),
    );
  }

  public rotateX(rad: number): MutableBufferGeometry {
    return this.applyMatrix4(mat4MakeRotationX(rad));
  }

  public rotateY(rad: number): MutableBufferGeometry {
    return this.applyMatrix4(mat4MakeRotationY(rad));
  }

  public rotateZ(rad: number): MutableBufferGeometry {
    return this.applyMatrix4(mat4MakeRotationZ(rad));
  }

  public translate(x: number, y: number, zz: number): MutableBufferGeometry {
    return this.applyMatrix4(mat4MakeTranslation({ x, y, zz }));
  }

  public toNonIndexed(): MutableBufferGeometry {
    return new MutableBufferGeometryImpl(toNonIndexed(this.toDescriptor()));
  }

  public clone(): MutableBufferGeometry {
    const attrs: Record<string, MutableBufferAttribute> = {};
    for (const [name, attr] of this.#attributes) {
      attrs[name] = attr.clone();
    }
    return new MutableBufferGeometryImpl({
      attributes: attrs,
      index: this.#index.pipe(Option.map((idx) => idx.clone())),
      groups: [...this.#groups],
      drawRange: { start: this.drawRange.start, count: this.drawRange.count },
      instanceCount: this.instanceCount,
    });
  }

  public dispose(): void {
    this.#disposed = true;
    this.#attributes.clear();
    this.#extraAttributes.clear();
    this.#index = Option.none();
    this.#groups.length = NOTHING;
    this.boundingBox = Option.none();
    this.boundingSphere = Option.none();
  }

  public getHandle(): MutableBufferGeometry {
    return this;
  }

  public toDescriptor(): BufferGeometry {
    const desc = bufferGeometry(collectDescriptors(this.#attributes), {
      extraAttributes: collectDescriptors(this.#extraAttributes),
      index: this.#index.pipe(Option.map((idx) => idx.toDescriptor())),
      groups: [...this.#groups],
      drawRange: { start: this.drawRange.start, count: this.drawRange.count },
      instanceCount: this.instanceCount,
    });
    return {
      ...desc,
      boundingBox: this.boundingBox.pipe(Option.map((box) => box.toImmutable())),
      boundingSphere: this.boundingSphere.pipe(Option.map((sph) => sph.toImmutable())),
    };
  }
}

export const createBufferGeometryHandle = (init: GeometryHandleInit = {}): MutableBufferGeometry =>
  new MutableBufferGeometryImpl(init);
