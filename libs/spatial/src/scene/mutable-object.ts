import { createMat4, createQuat, createUuid, createVec3 } from "@effect-three/math/math";
import {
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  NOTHING,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Schema, Struct } from "effect";

import { createEventDispatcher } from "#/events/index.ts";
import type {
  BeforeRenderHook,
  FrustumTest,
  MutableLayers,
  MutableMat4,
  MutableObject3D,
  MutableQuat,
  MutableSphere,
  MutableVec3,
  Object3DChildRef,
  ObjectCopySource,
  ObjectEvent,
  ObjectListener,
  QuatTarget,
  SceneNodeBaseOptions,
  SceneNodeKind,
  Vec3,
  Vec3Target,
} from "#/types.ts";

import { createLayers } from "./mutable-layers.ts";
import { ObjectPose } from "./object-pose.ts";

type ObjectEvents = ReturnType<typeof createEventDispatcher<ObjectEvent, Object3DChildRef>>;

/** @hime5 effect-three.scene.mutable-object.json-copy */
const JsonCopy = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

const copyThroughJson = (source: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Schema.encodeUnknownOption(JsonCopy)(source).pipe(
    Option.flatMap(Schema.decodeUnknownOption(JsonCopy)),
    Option.match({ onNone: () => ({}), onSome: (copied) => ({ ...copied }) }),
  );

const givenFlags = (options: SceneNodeBaseOptions): Partial<SceneNodeBaseOptions> =>
  Struct.pick(options, [
    "castShadow",
    "freezeMatrixWorld",
    "frustumCulled",
    "name",
    "receiveShadow",
    "renderOrder",
    "visible",
  ]);

export class MutableObject3DBase extends ObjectPose implements MutableObject3D {
  public readonly kind: SceneNodeKind;
  public readonly isObject3D = true;
  public readonly isCamera: boolean;
  public name = "";
  public visible = true;
  public castShadow = false;
  public receiveShadow = false;
  public frustumCulled = true;
  public renderOrder = NOTHING;
  public freezeMatrixWorld = false;
  public layers: MutableLayers = createLayers(NOTHING);
  public userData: Record<string, unknown> = {};
  public boundingSphere: Option.Option<MutableSphere> = Option.none();
  public onBeforeRender: Option.Option<BeforeRenderHook>;
  #uuid: Option.Option<string> = Option.none();
  #parent: Option.Option<Object3DChildRef> = Option.none();
  #events: Option.Option<ObjectEvents> = Option.none();
  readonly #children: Object3DChildRef[] = [];

  public constructor(kind: SceneNodeKind, options: SceneNodeBaseOptions = {}) {
    super(options);
    this.kind = kind;
    this.isCamera = options.isCamera ?? false;
    Object.assign(this, givenFlags(options));
    this.onBeforeRender = Option.fromUndefinedOr(options.onBeforeRender);
    this.layers.mask = options.layers ?? WHOLE;
  }

  public get uuid(): string {
    const known = Option.getOrElse(this.#uuid, () => createUuid(Math.random));
    this.#uuid = Option.some(known);
    return known;
  }

  public set uuid(value: string) {
    this.#uuid = Option.some(value);
  }

  public get isGroup(): boolean {
    return this.kind === "group";
  }

  public get isBone(): boolean {
    return this.kind === "bone";
  }

  public get isMesh(): boolean {
    return this.kind === "mesh" || this.kind === "instanced-mesh" || this.kind === "batched-mesh";
  }

  public get isLineSegments(): boolean {
    return this.kind === "line-segments";
  }

  public get isLod(): boolean {
    return this.kind === "lod";
  }

  public get isInstancedMesh(): boolean {
    return this.kind === "instanced-mesh";
  }

  public get isMultiDrawMesh(): boolean {
    return this.kind === "batched-mesh";
  }

  public get isScene(): boolean {
    return this.kind === "scene";
  }

  public get isLight(): boolean {
    return this.kind === "light";
  }

  public get parent(): Option.Option<Object3DChildRef> {
    return this.#parent;
  }

  public get children(): readonly Object3DChildRef[] {
    return this.#children;
  }

  #dispatcher(): ObjectEvents {
    const known = Option.getOrElse(this.#events, () =>
      createEventDispatcher<ObjectEvent, Object3DChildRef>(this),
    );
    this.#events = Option.some(known);
    return known;
  }

  public addEventListener(type: string, listener: ObjectListener): void {
    this.#dispatcher().addEventListener(type, listener);
  }

  public hasEventListener(type: string, listener: ObjectListener): boolean {
    return this.#dispatcher().hasEventListener(type, listener);
  }

  public removeEventListener(type: string, listener: ObjectListener): void {
    this.#dispatcher().removeEventListener(type, listener);
  }

  public dispatchEvent(event: ObjectEvent): void {
    if (Option.isSome(this.#events)) {
      this.#events.value.dispatchEvent(event);
    }
  }

  public getName(): string {
    return this.name;
  }

  public getParent(): Option.Option<Object3DChildRef> {
    return this.#parent;
  }

  public setParent(parent: Option.Option<Object3DChildRef>): void {
    this.#parent = parent;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
  }

  public setBeforeRender(hook: Option.Option<BeforeRenderHook>): void {
    this.onBeforeRender = hook;
  }

  public getBeforeRender(): Option.Option<BeforeRenderHook> {
    return this.onBeforeRender;
  }

  #adopt(child: Object3DChildRef): void {
    child.removeFromParent();
    child.setParent(Option.some(this));
    this.#children.push(child);
  }

  #announceArrival(child: Object3DChildRef): void {
    child.dispatchEvent({ type: "added" });
    this.dispatchEvent({ type: "childadded", child });
  }

  public add(...children: readonly Object3DChildRef[]): this {
    for (const child of children) {
      if (child !== this) {
        this.#adopt(child);
        this.#announceArrival(child);
      }
    }
    return this;
  }

  #release(child: Object3DChildRef): void {
    const index = this.#children.indexOf(child);
    if (index < NOTHING) {
      return;
    }
    child.setParent(Option.none());
    this.#children.splice(index, WHOLE);
    child.dispatchEvent({ type: "removed" });
    this.dispatchEvent({ type: "childremoved", child });
  }

  public remove(...children: readonly Object3DChildRef[]): this {
    for (const child of children) {
      this.#release(child);
    }
    return this;
  }

  public removeFromParent(): this {
    if (Option.isSome(this.#parent)) {
      this.#parent.value.remove(this);
    }
    return this;
  }

  public clear(): this {
    return this.remove(...this.#children);
  }

  #intoLocal(child: Object3DChildRef): MutableMat4 {
    this.updateWorldMatrix(true, false);
    const intoLocal = this.matrixWorld.clone().invert();
    const previous = child.getParent();
    if (Option.isSome(previous)) {
      previous.value.updateWorldMatrix(true, false);
      intoLocal.multiply(previous.value.matrixWorld);
    }
    return intoLocal;
  }

  public attach(child: Object3DChildRef): this {
    child.applyMatrix4(this.#intoLocal(child));
    this.#adopt(child);
    child.updateWorldMatrix(false, true);
    this.#announceArrival(child);
    return this;
  }

  #composeWorld(): void {
    if (!this.matrixWorldAutoUpdate) {
      return;
    }
    if (Option.isNone(this.#parent)) {
      this.matrixWorld.copy(this.matrix);
      return;
    }
    this.matrixWorld.multiplyMatrices(this.#parent.value.matrixWorld, this.matrix);
  }

  #refreshWorld(force: boolean): boolean {
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    if (!this.matrixWorldNeedsUpdate && !force) {
      return false;
    }
    this.#composeWorld();
    this.matrixWorldNeedsUpdate = false;
    return true;
  }

  public updateMatrixWorld(force = false): void {
    if (this.freezeMatrixWorld) {
      return;
    }
    const isRefreshed = this.#refreshWorld(force);
    for (const child of this.#children) {
      child.updateMatrixWorld(isRefreshed);
    }
  }

  public updateWorldMatrix(updateParents = false, updateChildren = false, force = false): boolean {
    let isForced = force;
    if (updateParents && Option.isSome(this.#parent)) {
      isForced = this.#parent.value.updateWorldMatrix(true, false) || force;
    }
    const isRefreshed = this.#refreshWorld(isForced);
    if (updateChildren) {
      for (const child of this.#children) {
        child.updateWorldMatrix(false, true, isRefreshed);
      }
    }
    return isRefreshed;
  }

  #facing(target: Vec3): MutableMat4 {
    this.updateWorldMatrix(true, false);
    const eye = createVec3().setFromMatrixPosition(this.matrixWorld);
    const facing = createMat4();
    if (this.isCamera || this.isLight) {
      facing.lookAt(eye, target, this.up);
    } else {
      facing.lookAt(target, eye, this.up);
    }
    return facing;
  }

  public lookAt(target: Vec3): this {
    const facing = this.#facing(target);
    this.quaternion.setFromRotationMatrix(facing);
    if (Option.isSome(this.#parent)) {
      facing.extractRotation(this.#parent.value.matrixWorld);
      this.quaternion.premultiply(createQuat().setFromRotationMatrix(facing).invert());
    }
    return this;
  }

  public localToWorld(vector: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(this.matrixWorld);
  }

  public worldToLocal(vector: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(this.matrixWorld.clone().invert());
  }

  public getWorldPosition(target: Vec3Target = createVec3()): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const cells = this.matrixWorld.elements;
    return target.set(
      cells[COLUMN_W_ROW_X] ?? NOTHING,
      cells[COLUMN_W_ROW_Y] ?? NOTHING,
      cells[COLUMN_W_ROW_Z] ?? NOTHING,
    );
  }

  public getWorldQuaternion(target: QuatTarget = createQuat()): MutableQuat {
    this.updateWorldMatrix(true, false);
    const turn = createQuat();
    this.matrixWorld.decompose(createVec3(), turn, createVec3());
    return target.copy(turn);
  }

  public getWorldScale(target: Vec3Target = createVec3()): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const size = createVec3();
    this.matrixWorld.decompose(createVec3(), createQuat(), size);
    return target.copy(size);
  }

  public getWorldDirection(target: Vec3Target = createVec3()): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const cells = this.matrixWorld.elements;
    return target
      .set(
        cells[COLUMN_Z_ROW_X] ?? NOTHING,
        cells[COLUMN_Z_ROW_Y] ?? NOTHING,
        cells[COLUMN_Z_ROW_Z] ?? NOTHING,
      )
      .normalize();
  }

  public intersectsFrustum(_frustum: FrustumTest): boolean {
    return this.isObject3D;
  }

  public traverse(visit: (entry: Object3DChildRef) => void): void {
    visit(this);
    for (const child of this.#children) {
      child.traverse(visit);
    }
  }

  public traverseVisible(visit: (entry: Object3DChildRef) => void): void {
    if (!this.visible) {
      return;
    }
    visit(this);
    for (const child of this.#children) {
      child.traverseVisible(visit);
    }
  }

  public traverseAncestors(visit: (entry: Object3DChildRef) => void): void {
    if (Option.isSome(this.#parent)) {
      visit(this.#parent.value);
      this.#parent.value.traverseAncestors(visit);
    }
  }

  public getObjectsByProperty(name: string, value: unknown): readonly Object3DChildRef[] {
    const found: Object3DChildRef[] = [];
    this.traverse((entry) => {
      if (Predicate.hasProperty(entry, name) && entry[name] === value) {
        found.push(entry);
      }
    });
    return found;
  }

  public getObjectByProperty(name: string, value: unknown): Option.Option<Object3DChildRef> {
    return EffArray.head(this.getObjectsByProperty(name, value));
  }

  public getObjectByName(name: string): Option.Option<Object3DChildRef> {
    return this.getObjectByProperty("name", name);
  }

  #copyPose(source: ObjectCopySource): void {
    this.up.copy(source.up);
    this.position.copy(source.position);
    this.rotation.order = source.rotation.order;
    this.quaternion.copy(source.quaternion);
    this.scale.copy(source.scale);
    this.pivot = source.pivot;
    this.#copyMatrices(source);
  }

  #copyMatrices(source: ObjectCopySource): void {
    this.matrix.copy(source.matrix);
    this.matrixWorld.copy(source.matrixWorld);
    this.matrixAutoUpdate = source.matrixAutoUpdate;
    this.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;
    this.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate;
    this.freezeMatrixWorld = source.freezeMatrixWorld;
  }

  #copyDisplay(source: ObjectCopySource): void {
    this.name = source.name;
    this.layers.mask = source.layers.mask;
    this.visible = source.visible;
    this.castShadow = source.castShadow;
    this.receiveShadow = source.receiveShadow;
    this.frustumCulled = source.frustumCulled;
    this.renderOrder = source.renderOrder;
    this.userData = copyThroughJson(source.userData);
  }

  public copy(source: ObjectCopySource, recursive = true): this {
    this.#copyPose(source);
    this.#copyDisplay(source);
    if (recursive) {
      for (const child of source.children) {
        this.add(child.clone());
      }
    }
    return this;
  }

  public clone(recursive = true): MutableObject3D {
    return new MutableObject3DBase(this.kind, { isCamera: this.isCamera }).copy(this, recursive);
  }

  public dispose(): void {
    this.dispatchEvent({ type: "dispose" });
  }
}

export const createObject3D = (options: SceneNodeBaseOptions = {}): MutableObject3D =>
  new MutableObject3DBase("object", options);

export const createGroup = (options: SceneNodeBaseOptions = {}): MutableObject3D =>
  new MutableObject3DBase("group", options);

export const createBone = (options: SceneNodeBaseOptions = {}): MutableObject3D =>
  new MutableObject3DBase("bone", options);

export const localToWorld = (node: Object3DChildRef, vector: Vec3Target): MutableVec3 =>
  node.localToWorld(vector);

export const getWorldPosition = (node: Object3DChildRef, target?: Vec3Target): MutableVec3 =>
  node.getWorldPosition(target);

export const getWorldQuaternion = (node: Object3DChildRef, target?: QuatTarget): MutableQuat =>
  node.getWorldQuaternion(target);

export const getWorldDirection = (node: Object3DChildRef, target?: Vec3Target): MutableVec3 =>
  node.getWorldDirection(target);

export const updateMatrixWorld = (node: Object3DChildRef, force = false): void => {
  node.updateMatrixWorld(force);
};

export const traverse = (
  node: Object3DChildRef,
  visit: (entry: Object3DChildRef) => void,
): void => {
  node.traverse(visit);
};

export const onBeforeRender = (
  node: Object3DChildRef,
  hook: BeforeRenderHook,
): Object3DChildRef => {
  node.setBeforeRender(Option.some(hook));
  return node;
};
