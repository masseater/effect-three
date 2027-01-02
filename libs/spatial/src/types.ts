import type {
  box3Empty,
  color,
  createBox3,
  createEuler,
  createFrustum,
  createMat4,
  createQuat,
  createSphere,
  createVec3,
  frustumFromProjection,
  mat3Identity,
  mat4Identity,
  quatIdentity,
  sphere,
  vec2,
  vec3,
  vec4,
} from "@effect-three/math/math";
import type { Option } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Vec3 = ReturnType<typeof vec3>;
export type Vec4 = ReturnType<typeof vec4>;
export type Quat = ReturnType<typeof quatIdentity>;
export type Mat3 = ReturnType<typeof mat3Identity>;
export type Mat4 = ReturnType<typeof mat4Identity>;
export type Box3 = ReturnType<typeof box3Empty>;
export type Sphere = ReturnType<typeof sphere>;
export type Frustum = ReturnType<typeof frustumFromProjection>;
export type Color = ReturnType<typeof color>;
export type DepthMode = Parameters<typeof frustumFromProjection>[1];
export type MutableVec3 = ReturnType<typeof createVec3>;
export type MutableQuat = ReturnType<typeof createQuat>;
export type MutableEuler = ReturnType<typeof createEuler>;
export type MutableMat4 = ReturnType<typeof createMat4>;
export type MutableBox3 = ReturnType<typeof createBox3>;
export type MutableSphere = ReturnType<typeof createSphere>;
export type MutableFrustum = ReturnType<typeof createFrustum>;
export type FrustumTest = Pick<MutableFrustum, "intersectsSphere">;

/** @hime5 effect-three.types.numeric-typed-array */
export type NumericTypedArray =
  | Float32Array
  | Float64Array
  | Uint16Array
  | Uint32Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Int8Array;

/** @hime5 effect-three.types.axis-key */
export type AxisKey = "x" | "y" | "zz";

/** @hime5 effect-three.types.buffer-usage */
export type BufferUsage =
  | "static-draw"
  | "dynamic-draw"
  | "stream-draw"
  | "static-read"
  | "dynamic-read"
  | "stream-read"
  | "static-copy"
  | "dynamic-copy"
  | "stream-copy";

/** @hime5 effect-three.types.attribute-step-mode */
export type AttributeStepMode = "vertex" | "instance";

/** @hime5 effect-three.types.buffer-update-range */
export interface BufferUpdateRange {
  readonly start: number;
  readonly count: number;
}

/** @hime5 effect-three.types.draw-range */
export interface DrawRange {
  readonly start: number;
  readonly count: number;
}

/** @hime5 effect-three.types.buffer-attribute */
export interface BufferAttribute {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly count: number;
  readonly usage: BufferUsage;
  readonly stepMode?: AttributeStepMode;
  readonly dynamic?: boolean;
}

/** @hime5 effect-three.types.geometry-group */
export interface GeometryGroup {
  readonly start: number;
  readonly count: number;
  readonly materialIndex: number;
}

/** @hime5 effect-three.types.buffer-geometry */
export interface BufferGeometry {
  readonly attributes: Readonly<Record<string, BufferAttribute>>;
  readonly extraAttributes?: Readonly<Record<string, BufferAttribute>>;
  readonly index: Option.Option<BufferAttribute>;
  readonly groups: readonly GeometryGroup[];
  readonly drawRange?: DrawRange;
  readonly instanceCount?: number;
  readonly boundingBox: Option.Option<Box3>;
  readonly boundingSphere: Option.Option<Sphere>;
}

/** @hime5 effect-three.types.mat4-like */
export type Mat4Like = Mat4 | Readonly<{ elements: Float32Array }>;

/** @hime5 effect-three.types.xyz-input */
export type XyzInput = Vec3 | readonly [number, number, number];

/** @hime5 effect-three.types.xyzw-input */
export type XyzwInput = Vec4 | readonly [number, number, number, number];

/** @hime5 effect-three.types.buffer-attribute-input */
export interface BufferAttributeInput {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly usage: BufferUsage;
  readonly stepMode?: AttributeStepMode;
  readonly dynamic?: boolean;
  readonly meshPerAttribute?: number;
  readonly toDescriptor?: () => BufferAttribute;
}

/** @hime5 effect-three.types.mutable-buffer-attribute */
export interface MutableBufferAttribute {
  array: NumericTypedArray;
  readonly itemSize: number;
  normalized: boolean;
  readonly count: number;
  usage: BufferUsage;
  dynamic: boolean;
  readonly stepMode: AttributeStepMode;
  readonly meshPerAttribute: number;
  version: number;
  needsUpdate: boolean;
  readonly updateRanges: readonly BufferUpdateRange[];
  readonly setUsage: (usage: BufferUsage) => MutableBufferAttribute;
  readonly clearUpdateRanges: () => MutableBufferAttribute;
  readonly addUpdateRange: (start: number, count: number) => MutableBufferAttribute;
  readonly getX: (index: number) => number;
  readonly getY: (index: number) => number;
  readonly getZ: (index: number) => number;
  readonly getW: (index: number) => number;
  readonly getComponent: (index: number, component: number) => number;
  readonly setX: (index: number, value: number) => MutableBufferAttribute;
  readonly setY: (index: number, value: number) => MutableBufferAttribute;
  readonly setZ: (index: number, value: number) => MutableBufferAttribute;
  readonly setW: (index: number, value: number) => MutableBufferAttribute;
  readonly setXY: (index: number, x: number, y: number) => MutableBufferAttribute;
  readonly setXYZ: (index: number, values: XyzInput) => MutableBufferAttribute;
  readonly setXYZW: (index: number, values: XyzwInput) => MutableBufferAttribute;
  readonly setComponent: (
    index: number,
    component: number,
    value: number,
  ) => MutableBufferAttribute;
  readonly clone: () => MutableBufferAttribute;
  readonly toDescriptor: () => BufferAttribute;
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

/** @hime5 effect-three.types.mutable-buffer-geometry */
export interface MutableBufferGeometry extends BufferGeometryRef {
  readonly attributes: Readonly<Record<string, MutableBufferAttribute>>;
  readonly extraAttributes: Readonly<Record<string, MutableBufferAttribute>>;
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
  readonly computeBoundingBox: () => MutableBox3;
  readonly computeBoundingSphere: () => MutableSphere;
  readonly computeVertexNormals: () => MutableBufferGeometry;
  readonly applyMatrix4: (mat: Mat4Like) => MutableBufferGeometry;
  readonly rotateX: (rad: number) => MutableBufferGeometry;
  readonly rotateY: (rad: number) => MutableBufferGeometry;
  readonly rotateZ: (rad: number) => MutableBufferGeometry;
  readonly translate: (x: number, y: number, zz: number) => MutableBufferGeometry;
  readonly toNonIndexed: () => MutableBufferGeometry;
  readonly clone: () => MutableBufferGeometry;
  readonly dispose: () => void;
  readonly toDescriptor: () => BufferGeometry;
}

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

/** @hime5 effect-three.types.multi-draw-range */
export interface MultiDrawRange {
  readonly start: number;
  readonly count: number;
  readonly instanceCount?: number;
  readonly boundingSphere?: Sphere;
  readonly visible?: boolean;
}
