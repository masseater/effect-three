import type { Option } from "effect";

import type {
  DepthMode,
  FrustumTest,
  Mat4Like,
  MutableEuler,
  MutableMat4,
  MutableQuat,
  MutableSphere,
  MutableVec3,
  Quat,
  Vec3,
} from "./math-types.ts";

export type {
  BufferGeometry,
  BufferGeometryInput,
  GeometryGroup,
  MutableBufferGeometry,
} from "./buffer-geometry/index.ts";
export type {
  BufferAttribute,
  MutableBufferAttribute,
  NumericTypedArray,
} from "./buffers/index.ts";
export type {
  Box3,
  DepthMode,
  FrustumTest,
  Mat4,
  Mat4Like,
  MutableBox3,
  MutableEuler,
  MutableFrustum,
  MutableMat4,
  MutableQuat,
  MutableSphere,
  MutableVec3,
  Quat,
  Sphere,
  Vec2,
  Vec3,
} from "./math-types.ts";

/** @hime5 effect-three.types.scene-node-kind */
export type SceneNodeKind =
  | "object"
  | "scene"
  | "group"
  | "mesh"
  | "instanced-mesh"
  | "batched-mesh"
  | "skinned-mesh"
  | "bone"
  | "lod"
  | "light"
  | "line"
  | "line-segments"
  | "line-loop"
  | "line2"
  | "points"
  | "sprite";

/** @hime5 effect-three.types.layers-source */
export interface LayersSource {
  readonly mask: number;
}

/** @hime5 effect-three.types.mutable-layers */
export interface MutableLayers {
  mask: number;
  readonly set: (channel: number) => MutableLayers;
  readonly enable: (channel: number) => MutableLayers;
  readonly disable: (channel: number) => MutableLayers;
  readonly toggle: (channel: number) => MutableLayers;
  readonly enableAll: () => MutableLayers;
  readonly disableAll: () => MutableLayers;
  readonly isEnabled: (channel: number) => boolean;
  readonly test: (other: LayersSource) => boolean;
}

/** @hime5 effect-three.types.vec3-target */
export interface Vec3Target {
  readonly set: (x: number, y: number, zz: number) => MutableVec3;
  readonly copy: (source: Vec3) => MutableVec3;
  readonly applyMatrix4: (mat: Readonly<{ elements: Float32Array }>) => MutableVec3;
  readonly normalize: () => MutableVec3;
}

/** @hime5 effect-three.types.quat-target */
export interface QuatTarget {
  readonly copy: (source: Quat) => MutableQuat;
}

/** @hime5 effect-three.types.before-render-hook */
export type BeforeRenderHook = (renderer: unknown, scene: unknown, camera: unknown) => void;

/** @hime5 effect-three.types.camera-matrix-source */
export interface CameraMatrixSource {
  readonly matrixWorld: Readonly<{ elements: Float32Array }>;
  readonly matrixWorldInverse: Readonly<{ elements: Float32Array }>;
  readonly projectionMatrix: Readonly<{ elements: Float32Array }>;
  readonly depthMode?: DepthMode;
  readonly reversedDepth?: boolean;
  readonly zoom?: number;
  readonly getWorldPosition: (target?: Vec3Target) => MutableVec3;
}

/** @hime5 effect-three.types.scene-node-base-options */
export interface SceneNodeBaseOptions {
  readonly name?: string;
  readonly visible?: boolean;
  readonly layers?: number;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly frustumCulled?: boolean;
  readonly renderOrder?: number;
  readonly matrixAutoUpdate?: boolean;
  readonly matrixWorldAutoUpdate?: boolean;
  readonly freezeMatrixWorld?: boolean;
  readonly isCamera?: boolean;
  readonly position?: Vec3;
  readonly quaternion?: Quat;
  readonly scale?: Vec3;
  readonly up?: Vec3;
  readonly pivot?: Vec3;
  readonly onBeforeRender?: BeforeRenderHook;
}

/** @hime5 effect-three.types.object-event */
export interface ObjectEvent {
  readonly type: string;
  readonly child?: Object3DChildRef;
  readonly data?: unknown;
  readonly handedness?: string | undefined;
}

/** @hime5 effect-three.types.object-listener */
export type ObjectListener = (event: ObjectEvent & Readonly<{ target: Object3DChildRef }>) => void;

/** @hime5 effect-three.types.object3d-child-ref */
export interface Object3DChildRef {
  readonly kind: SceneNodeKind;
  readonly isObject3D: boolean;
  readonly isGroup: boolean;
  readonly isBone: boolean;
  readonly isMesh: boolean;
  readonly isLineSegments: boolean;
  readonly isLod: boolean;
  readonly isInstancedMesh: boolean;
  readonly isMultiDrawMesh: boolean;
  readonly isScene: boolean;
  readonly isCamera: boolean;
  readonly isLight: boolean;
  readonly visible: boolean;
  readonly matrixWorld: Readonly<{ elements: Float32Array }>;
  readonly children: readonly Object3DChildRef[];
  readonly getName: () => string;
  readonly getParent: () => Option.Option<Object3DChildRef>;
  readonly setParent: (parent: Option.Option<Object3DChildRef>) => void;
  readonly remove: (...children: readonly Object3DChildRef[]) => Object3DChildRef;
  readonly removeFromParent: () => Object3DChildRef;
  readonly applyMatrix4: (mat: Mat4Like) => void;
  readonly intersectsFrustum: (frustum: FrustumTest) => boolean;
  readonly dispatchEvent: (event: ObjectEvent) => void;
  readonly clone: (recursive?: boolean) => Object3DChildRef;
  readonly setVisible: (visible: boolean) => void;
  readonly setBeforeRender: (hook: Option.Option<BeforeRenderHook>) => void;
  readonly getBeforeRender: () => Option.Option<BeforeRenderHook>;
  readonly updateMatrix: () => void;
  readonly updateMatrixWorld: (force?: boolean) => void;
  readonly updateWorldMatrix: (
    updateParents?: boolean,
    updateChildren?: boolean,
    force?: boolean,
  ) => boolean;
  readonly localToWorld: (vector: Vec3Target) => MutableVec3;
  readonly worldToLocal: (vector: Vec3Target) => MutableVec3;
  readonly getWorldPosition: (target?: Vec3Target) => MutableVec3;
  readonly getWorldQuaternion: (target?: QuatTarget) => MutableQuat;
  readonly getWorldScale: (target?: Vec3Target) => MutableVec3;
  readonly getWorldDirection: (target?: Vec3Target) => MutableVec3;
  readonly traverse: (visit: (entry: Object3DChildRef) => void) => void;
  readonly traverseVisible: (visit: (entry: Object3DChildRef) => void) => void;
  readonly traverseAncestors: (visit: (entry: Object3DChildRef) => void) => void;
}

/** @hime5 effect-three.types.object-copy-source */
export interface ObjectCopySource {
  readonly name: string;
  readonly visible: boolean;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly frustumCulled: boolean;
  readonly renderOrder: number;
  readonly matrixAutoUpdate: boolean;
  readonly matrixWorldAutoUpdate: boolean;
  readonly matrixWorldNeedsUpdate: boolean;
  readonly freezeMatrixWorld: boolean;
  readonly position: Vec3;
  readonly rotation: Readonly<Pick<MutableEuler, "order">>;
  readonly quaternion: Quat;
  readonly scale: Vec3;
  readonly up: Vec3;
  readonly pivot: Option.Option<Vec3>;
  readonly matrix: Mat4Like;
  readonly matrixWorld: Mat4Like;
  readonly layers: LayersSource;
  readonly userData: Readonly<Record<string, unknown>>;
  readonly children: readonly Object3DChildRef[];
}

/** @hime5 effect-three.types.mutable-object3d */
export interface MutableObject3D extends Object3DChildRef {
  uuid: string;
  name: string;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  frustumCulled: boolean;
  renderOrder: number;
  matrixAutoUpdate: boolean;
  matrixWorldAutoUpdate: boolean;
  matrixWorldNeedsUpdate: boolean;
  freezeMatrixWorld: boolean;
  readonly position: MutableVec3;
  readonly rotation: MutableEuler;
  readonly quaternion: MutableQuat;
  readonly scale: MutableVec3;
  readonly up: MutableVec3;
  pivot: Option.Option<Vec3>;
  matrix: MutableMat4;
  matrixWorld: MutableMat4;
  layers: MutableLayers;
  readonly parent: Option.Option<Object3DChildRef>;
  readonly children: readonly Object3DChildRef[];
  userData: Record<string, unknown>;
  boundingSphere: Option.Option<MutableSphere>;
  onBeforeRender: Option.Option<BeforeRenderHook>;
  readonly add: (...children: readonly Object3DChildRef[]) => MutableObject3D;
  readonly remove: (...children: readonly Object3DChildRef[]) => MutableObject3D;
  readonly removeFromParent: () => MutableObject3D;
  readonly clear: () => MutableObject3D;
  readonly attach: (child: Object3DChildRef) => MutableObject3D;
  readonly lookAt: (target: Vec3) => MutableObject3D;
  readonly applyQuaternion: (turn: Quat) => MutableObject3D;
  readonly rotateOnAxis: (axis: Vec3, angle: number) => MutableObject3D;
  readonly rotateOnWorldAxis: (axis: Vec3, angle: number) => MutableObject3D;
  readonly rotateX: (angle: number) => MutableObject3D;
  readonly rotateY: (angle: number) => MutableObject3D;
  readonly rotateZ: (angle: number) => MutableObject3D;
  readonly translateOnAxis: (axis: Vec3, distance: number) => MutableObject3D;
  readonly translateX: (distance: number) => MutableObject3D;
  readonly translateY: (distance: number) => MutableObject3D;
  readonly translateZ: (distance: number) => MutableObject3D;
  readonly getObjectByName: (name: string) => Option.Option<Object3DChildRef>;
  readonly getObjectByProperty: (name: string, value: unknown) => Option.Option<Object3DChildRef>;
  readonly getObjectsByProperty: (name: string, value: unknown) => readonly Object3DChildRef[];
  readonly addEventListener: (type: string, listener: ObjectListener) => void;
  readonly hasEventListener: (type: string, listener: ObjectListener) => boolean;
  readonly removeEventListener: (type: string, listener: ObjectListener) => void;
  readonly copy: (source: ObjectCopySource, recursive?: boolean) => MutableObject3D;
  readonly clone: (recursive?: boolean) => MutableObject3D;
  readonly dispose: () => void;
}
