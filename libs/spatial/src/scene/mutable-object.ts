import {
  EIGHT,
  FOURTEEN,
  NINE,
  ONE,
  TEN,
  THIRTEEN,
  TWELVE,
  ZERO,
} from "@effect-three/core/numbers";
import { createEuler, createMat4, createQuat, createVec3, vec3 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type {
  BeforeRenderHook,
  MutableEuler,
  MutableLayers,
  MutableMat4,
  MutableObject3D,
  MutableQuat,
  MutableSphere,
  MutableVec3,
  Object3DChildRef,
  QuatTarget,
  SceneNodeBaseOptions,
  SceneNodeKind,
  Vec3,
  Vec3Target,
} from "#/types.ts";

import { createLayers } from "./mutable-layers.ts";

/** @hime5 effect-three.scene.mutable-object.euler-snap */
interface EulerSnapshot {
  x: number;
  y: number;
  zz: number;
  order: MutableEuler["order"];
}

/** @hime5 effect-three.scene.mutable-object.z-axis */
const Z_AXIS: Vec3 = vec3(ZERO, ZERO, ONE);

const resolveVec3Target = (target?: Vec3Target): Vec3Target => {
  if (Predicate.isNotUndefined(target)) {
    return target;
  }
  return createVec3();
};

const resolveQuatTarget = (target?: QuatTarget): QuatTarget => {
  if (Predicate.isNotUndefined(target)) {
    return target;
  }
  return createQuat();
};

export class MutableObject3DBase implements MutableObject3D {
  public readonly kind: SceneNodeKind;
  public readonly isObject3D = true;
  public readonly isCamera: boolean;
  public name = "";
  public visible = true;
  public castShadow = false;
  public receiveShadow = false;
  public frustumCulled = true;
  public renderOrder = ZERO;
  public matrixAutoUpdate = true;
  public matrixWorldAutoUpdate = true;
  public matrixWorldNeedsUpdate = true;
  public freezeMatrixWorld = false;
  public readonly position: MutableVec3 = createVec3();
  public readonly rotation: MutableEuler = createEuler();
  public readonly quaternion: MutableQuat = createQuat();
  public readonly scale: MutableVec3 = createVec3(ONE, ONE, ONE);
  public readonly up: MutableVec3 = createVec3(ZERO, ONE, ZERO);
  public readonly matrix: MutableMat4 = createMat4();
  public readonly matrixWorld: MutableMat4 = createMat4();
  public readonly layers: MutableLayers = createLayers(ZERO);
  public readonly userData: Record<string, unknown> = {};
  public boundingSphere: Option.Option<MutableSphere> = Option.none();
  public onBeforeRender: Option.Option<BeforeRenderHook> = Option.none();
  #parent: Option.Option<Object3DChildRef> = Option.none();
  readonly #children: Object3DChildRef[] = [];
  readonly #skipEulerSync: boolean;
  readonly #eulerSnap: EulerSnapshot = { x: ZERO, y: ZERO, zz: ZERO, order: "XYZ" };
  readonly #scratchMat: MutableMat4 = createMat4();
  readonly #scratchPos: MutableVec3 = createVec3();
  readonly #scratchQuat: MutableQuat = createQuat();
  readonly #scratchScale: MutableVec3 = createVec3();

  public constructor(kind: SceneNodeKind, options: SceneNodeBaseOptions = {}) {
    this.kind = kind;
    this.isCamera = options.isCamera ?? false;
    this.#skipEulerSync = kind === "bone";
    this.#applyDisplayOptions(options);
    this.#applyMatrixOptions(options);
    this.#applyInitialTransforms(options);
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

  #applyDisplayOptions(options: SceneNodeBaseOptions): void {
    this.name = options.name ?? "";
    this.visible = options.visible ?? true;
    this.castShadow = options.castShadow ?? false;
    this.receiveShadow = options.receiveShadow ?? false;
    this.frustumCulled = options.frustumCulled ?? true;
    this.renderOrder = options.renderOrder ?? ZERO;
    this.onBeforeRender = Option.fromUndefinedOr(options.onBeforeRender);
  }

  #applyMatrixOptions(options: SceneNodeBaseOptions): void {
    this.matrixAutoUpdate = options.matrixAutoUpdate ?? true;
    this.matrixWorldAutoUpdate = options.matrixWorldAutoUpdate ?? true;
    this.freezeMatrixWorld = options.freezeMatrixWorld ?? false;
  }

  #applyInitialTransforms(options: SceneNodeBaseOptions): void {
    if (Predicate.isNotUndefined(options.position)) {
      this.position.copy(options.position);
    }
    if (Predicate.isNotUndefined(options.quaternion)) {
      this.quaternion.copy(options.quaternion);
    }
    if (Predicate.isNotUndefined(options.scale)) {
      this.scale.copy(options.scale);
    }
    if (Predicate.isNotUndefined(options.up)) {
      this.up.copy(options.up);
    }
    if (Predicate.isNotUndefined(options.layers)) {
      this.layers.mask = options.layers;
    }
  }

  public get parent(): Option.Option<Object3DChildRef> {
    return this.#parent;
  }

  public get children(): readonly Object3DChildRef[] {
    return this.#children;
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

  public removeChildRef(child: Object3DChildRef): void {
    const idx = this.#children.indexOf(child);
    if (idx >= ZERO) {
      this.#children.splice(idx, ONE);
    }
  }

  #attachOne(child: Object3DChildRef): void {
    if (child === this) {
      return;
    }
    const prevParent = child.getParent();
    if (Option.isSome(prevParent)) {
      prevParent.value.removeChildRef(child);
    }
    child.setParent(Option.some(this));
    this.#children.push(child);
  }

  public add(...children: readonly Object3DChildRef[]): MutableObject3D {
    for (const child of children) {
      this.#attachOne(child);
    }
    return this;
  }

  public remove(...children: readonly Object3DChildRef[]): MutableObject3D {
    for (const child of children) {
      const idx = this.#children.indexOf(child);
      if (idx >= ZERO) {
        this.#children.splice(idx, ONE);
        child.setParent(Option.none());
      }
    }
    return this;
  }

  #recordEulerSnap(): void {
    this.#eulerSnap.x = this.rotation.x;
    this.#eulerSnap.y = this.rotation.y;
    this.#eulerSnap.zz = this.rotation.zz;
    this.#eulerSnap.order = this.rotation.order;
  }

  #syncQuatFromEulerIfDirty(): void {
    if (this.#skipEulerSync) {
      return;
    }
    const dirty =
      this.rotation.x !== this.#eulerSnap.x ||
      this.rotation.y !== this.#eulerSnap.y ||
      this.rotation.zz !== this.#eulerSnap.zz ||
      this.rotation.order !== this.#eulerSnap.order;
    if (dirty) {
      this.quaternion.setFromEuler(this.rotation);
      this.#recordEulerSnap();
    }
  }

  public updateMatrix(): void {
    this.#syncQuatFromEulerIfDirty();
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.matrixWorldNeedsUpdate = true;
  }

  #composeWorldFromParent(): void {
    if (Option.isNone(this.#parent)) {
      this.matrixWorld.copy(this.matrix);
      return;
    }
    this.matrixWorld.multiplyMatrices(this.#parent.value.matrixWorld, this.matrix);
  }

  #refreshWorldMatrix(force: boolean): boolean {
    if (!this.matrixWorldNeedsUpdate && !force) {
      return force;
    }
    if (this.matrixWorldAutoUpdate || force) {
      this.#composeWorldFromParent();
    }
    this.matrixWorldNeedsUpdate = false;
    return true;
  }

  public updateMatrixWorld(force = false): void {
    if (this.freezeMatrixWorld) {
      return;
    }
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    const nextForce = this.#refreshWorldMatrix(force);
    for (const child of this.#children) {
      child.updateMatrixWorld(nextForce);
    }
  }

  public updateWorldMatrix(updateParents = false, updateChildren = false): void {
    if (updateParents && Option.isSome(this.#parent)) {
      this.#parent.value.updateWorldMatrix(true, false);
    }
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    this.#composeWorldFromParent();
    if (updateChildren) {
      for (const child of this.#children) {
        child.updateWorldMatrix(false, true);
      }
    }
  }

  #computeLookAtRotation(target: Vec3): void {
    this.updateWorldMatrix(true, false);
    this.#scratchPos.setFromMatrixPosition(this.matrixWorld);
    if (this.isCamera || this.isLight) {
      this.#scratchMat.lookAt(this.#scratchPos, target, this.up);
    } else {
      this.#scratchMat.lookAt(target, this.#scratchPos, this.up);
    }
    this.quaternion.setFromRotationMatrix(this.#scratchMat);
  }

  public lookAt(target: Vec3): MutableObject3D {
    this.#computeLookAtRotation(target);
    if (Option.isSome(this.#parent)) {
      this.#scratchMat.extractRotation(this.#parent.value.matrixWorld);
      this.#scratchQuat.setFromRotationMatrix(this.#scratchMat).invert();
      this.quaternion.premultiply(this.#scratchQuat);
    }
    this.rotation.setFromQuaternion(this.quaternion, this.rotation.order);
    this.#recordEulerSnap();
    return this;
  }

  public rotateZ(rad: number): MutableObject3D {
    this.#scratchQuat.setFromAxisAngle(Z_AXIS, rad);
    this.quaternion.multiply(this.#scratchQuat);
    this.rotation.setFromQuaternion(this.quaternion, this.rotation.order);
    this.#recordEulerSnap();
    return this;
  }

  public localToWorld(vector: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(this.matrixWorld);
  }

  public getWorldPosition(target?: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const out = resolveVec3Target(target);
    const el = this.matrixWorld.elements;
    return out.set(el[TWELVE] ?? ZERO, el[THIRTEEN] ?? ZERO, el[FOURTEEN] ?? ZERO);
  }

  public getWorldQuaternion(target?: QuatTarget): MutableQuat {
    this.updateWorldMatrix(true, false);
    const out = resolveQuatTarget(target);
    this.matrixWorld.decompose(this.#scratchPos, this.#scratchQuat, this.#scratchScale);
    return out.copy(this.#scratchQuat);
  }

  public getWorldScale(target?: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const out = resolveVec3Target(target);
    this.matrixWorld.decompose(this.#scratchPos, this.#scratchQuat, this.#scratchScale);
    return out.copy(this.#scratchScale);
  }

  public getWorldDirection(target?: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const out = resolveVec3Target(target);
    const el = this.matrixWorld.elements;
    return out.set(el[EIGHT] ?? ZERO, el[NINE] ?? ZERO, el[TEN] ?? ZERO).normalize();
  }

  public traverse(visit: (entry: Object3DChildRef) => void): void {
    visit(this);
    for (const child of this.#children) {
      child.traverse(visit);
    }
  }

  public dispose(): void {
    this.#children.length = ZERO;
    this.#parent = Option.none();
    this.onBeforeRender = Option.none();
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
