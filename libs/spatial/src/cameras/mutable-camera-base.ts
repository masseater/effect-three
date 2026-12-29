import { EIGHT, NINE, ONE, TEN, ZERO } from "@effect-three/core/numbers";
import { createMat4, createVec3 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import { createObject3D } from "#/scene/index.ts";
import type {
  BeforeRenderHook,
  DepthMode,
  Mat4,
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

import type { CameraKind, CameraState, CameraViewOffset } from "./cameras.ts";

/** @hime5 effect-three.cameras.mutable-camera-base.default-near */
export const DEFAULT_CAMERA_NEAR = 0.1;

/** @hime5 effect-three.cameras.mutable-camera-base.default-far */
export const DEFAULT_CAMERA_FAR = 2000;

/** @hime5 effect-three.cameras.mutable-camera-base.options */
export interface CameraBaseOptions extends SceneNodeBaseOptions {
  readonly near?: number;
  readonly far?: number;
  readonly zoom?: number;
  readonly depthMode?: DepthMode;
  readonly reversedDepth?: boolean;
  readonly viewOffset?: CameraViewOffset;
}

/** @hime5 effect-three.cameras.mutable-camera-base.handle */
export interface MutableCameraBaseHandle extends MutableObject3D {
  near: number;
  far: number;
  zoom: number;
  depthMode: DepthMode;
  reversedDepth: boolean;
  view: Option.Option<CameraViewOffset>;
  readonly projectionMatrix: MutableMat4;
  readonly projectionMatrixInverse: MutableMat4;
  readonly matrixWorldInverse: MutableMat4;
  readonly toCameraState: () => CameraState;
}

const resolveCamTarget = (target?: Vec3Target): Vec3Target => {
  if (Predicate.isNotUndefined(target)) {
    return target;
  }
  return createVec3();
};

export abstract class MutableCameraBase implements MutableCameraBaseHandle {
  public readonly kind: SceneNodeKind = "object";
  public readonly isObject3D = true;
  public readonly isGroup = false;
  public readonly isBone = false;
  public readonly isMesh = false;
  public readonly isLineSegments = false;
  public readonly isLod = false;
  public readonly isInstancedMesh = false;
  public readonly isMultiDrawMesh = false;
  public readonly isScene = false;
  public readonly isCamera = true;
  public readonly isLight = false;
  public near: number;
  public far: number;
  public zoom: number;
  public depthMode: DepthMode;
  public reversedDepth: boolean;
  public view: Option.Option<CameraViewOffset>;
  public readonly projectionMatrix: MutableMat4 = createMat4();
  public readonly projectionMatrixInverse: MutableMat4 = createMat4();
  public readonly matrixWorldInverse: MutableMat4 = createMat4();
  readonly #cameraKind: CameraKind;
  readonly #node: MutableObject3D;

  public constructor(cameraKind: CameraKind, options: CameraBaseOptions = {}) {
    this.#cameraKind = cameraKind;
    this.#node = createObject3D({ ...options, isCamera: true });
    this.near = options.near ?? DEFAULT_CAMERA_NEAR;
    this.far = options.far ?? DEFAULT_CAMERA_FAR;
    this.zoom = options.zoom ?? ONE;
    this.depthMode = options.depthMode ?? "webgpu-zero-to-one";
    this.reversedDepth = options.reversedDepth ?? false;
    this.view = Option.fromUndefinedOr(options.viewOffset);
  }

  public get name(): string {
    return this.#node.name;
  }

  public set name(value: string) {
    this.#node.name = value;
  }

  public get visible(): boolean {
    return this.#node.visible;
  }

  public set visible(value: boolean) {
    this.#node.visible = value;
  }

  public get castShadow(): boolean {
    return this.#node.castShadow;
  }

  public set castShadow(value: boolean) {
    this.#node.castShadow = value;
  }

  public get receiveShadow(): boolean {
    return this.#node.receiveShadow;
  }

  public set receiveShadow(value: boolean) {
    this.#node.receiveShadow = value;
  }

  public get frustumCulled(): boolean {
    return this.#node.frustumCulled;
  }

  public set frustumCulled(value: boolean) {
    this.#node.frustumCulled = value;
  }

  public get renderOrder(): number {
    return this.#node.renderOrder;
  }

  public set renderOrder(value: number) {
    this.#node.renderOrder = value;
  }

  public get matrixAutoUpdate(): boolean {
    return this.#node.matrixAutoUpdate;
  }

  public set matrixAutoUpdate(value: boolean) {
    this.#node.matrixAutoUpdate = value;
  }

  public get matrixWorldAutoUpdate(): boolean {
    return this.#node.matrixWorldAutoUpdate;
  }

  public set matrixWorldAutoUpdate(value: boolean) {
    this.#node.matrixWorldAutoUpdate = value;
  }

  public get matrixWorldNeedsUpdate(): boolean {
    return this.#node.matrixWorldNeedsUpdate;
  }

  public set matrixWorldNeedsUpdate(value: boolean) {
    this.#node.matrixWorldNeedsUpdate = value;
  }

  public get freezeMatrixWorld(): boolean {
    return this.#node.freezeMatrixWorld;
  }

  public set freezeMatrixWorld(value: boolean) {
    this.#node.freezeMatrixWorld = value;
  }

  public get position(): MutableVec3 {
    return this.#node.position;
  }

  public get rotation(): MutableEuler {
    return this.#node.rotation;
  }

  public get quaternion(): MutableQuat {
    return this.#node.quaternion;
  }

  public get scale(): MutableVec3 {
    return this.#node.scale;
  }

  public get up(): MutableVec3 {
    return this.#node.up;
  }

  public get matrix(): MutableMat4 {
    return this.#node.matrix;
  }

  public get matrixWorld(): MutableMat4 {
    return this.#node.matrixWorld;
  }

  public get layers(): MutableLayers {
    return this.#node.layers;
  }

  public get parent(): Option.Option<Object3DChildRef> {
    return this.#node.parent;
  }

  public get children(): readonly Object3DChildRef[] {
    return this.#node.children;
  }

  public get userData(): Record<string, unknown> {
    return this.#node.userData;
  }

  public get boundingSphere(): Option.Option<MutableSphere> {
    return this.#node.boundingSphere;
  }

  public set boundingSphere(value: Option.Option<MutableSphere>) {
    this.#node.boundingSphere = value;
  }

  public get onBeforeRender(): Option.Option<BeforeRenderHook> {
    return this.#node.onBeforeRender;
  }

  public set onBeforeRender(value: Option.Option<BeforeRenderHook>) {
    this.#node.onBeforeRender = value;
  }

  public getName(): string {
    return this.#node.getName();
  }

  public getParent(): Option.Option<Object3DChildRef> {
    return this.#node.getParent();
  }

  public setParent(parent: Option.Option<Object3DChildRef>): void {
    this.#node.setParent(parent);
  }

  public removeChildRef(child: Object3DChildRef): void {
    this.#node.removeChildRef(child);
  }

  public setVisible(visible: boolean): void {
    this.#node.setVisible(visible);
  }

  public setBeforeRender(hook: Option.Option<BeforeRenderHook>): void {
    this.#node.setBeforeRender(hook);
  }

  public getBeforeRender(): Option.Option<BeforeRenderHook> {
    return this.#node.getBeforeRender();
  }

  public add(...children: readonly Object3DChildRef[]): MutableObject3D {
    this.#node.add(...children);
    return this;
  }

  public remove(...children: readonly Object3DChildRef[]): MutableObject3D {
    this.#node.remove(...children);
    return this;
  }

  public lookAt(target: Vec3): MutableObject3D {
    this.#node.lookAt(target);
    return this;
  }

  public rotateZ(rad: number): MutableObject3D {
    this.#node.rotateZ(rad);
    return this;
  }

  public localToWorld(vector: Vec3Target): MutableVec3 {
    return this.#node.localToWorld(vector);
  }

  public getWorldPosition(target?: Vec3Target): MutableVec3 {
    return this.#node.getWorldPosition(target);
  }

  public getWorldQuaternion(target?: QuatTarget): MutableQuat {
    return this.#node.getWorldQuaternion(target);
  }

  public getWorldScale(target?: Vec3Target): MutableVec3 {
    return this.#node.getWorldScale(target);
  }

  public traverse(visit: (entry: Object3DChildRef) => void): void {
    visit(this);
    for (const child of this.#node.children) {
      child.traverse(visit);
    }
  }

  public dispose(): void {
    this.#node.dispose();
  }

  public updateMatrix(): void {
    this.#node.updateMatrix();
  }

  protected writeProjection(mat: Mat4): void {
    this.projectionMatrix.copy(mat);
    this.projectionMatrixInverse.copy(mat).invert();
  }

  public updateMatrixWorld(force = false): void {
    this.#node.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.#node.matrixWorld).invert();
  }

  public updateWorldMatrix(updateParents = false, updateChildren = false): void {
    this.#node.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorldInverse.copy(this.#node.matrixWorld).invert();
  }

  public getWorldDirection(target?: Vec3Target): MutableVec3 {
    this.updateWorldMatrix(true, false);
    const out = resolveCamTarget(target);
    const el = this.#node.matrixWorld.elements;
    return out.set(-(el[EIGHT] ?? ZERO), -(el[NINE] ?? ZERO), -(el[TEN] ?? ZERO)).normalize();
  }

  public toCameraState(): CameraState {
    return {
      kind: this.#cameraKind,
      depthMode: this.depthMode,
      position: this.#node.position.toImmutable(),
      quaternion: this.#node.quaternion.toImmutable(),
      worldMatrix: this.#node.matrixWorld.toImmutable(),
      viewMatrix: this.matrixWorldInverse.toImmutable(),
      projectionMatrix: this.projectionMatrix.toImmutable(),
      near: this.near,
      far: this.far,
    };
  }
}
