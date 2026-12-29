import type { Option } from "effect";

/** @hime5 effect-three.types.vec2 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** @hime5 effect-three.types.vec3 */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
}

/** @hime5 effect-three.types.euler-order */
export type EulerOrder = "XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY";

/** @hime5 effect-three.types.quat */
export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly ww: number;
}

/** @hime5 effect-three.types.mat3 */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** @hime5 effect-three.types.mat4 */
export type Mat4 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** @hime5 effect-three.types.depth-mode */
export type DepthMode = "webgpu-zero-to-one" | "webgl-neg-one-to-one";

/** @hime5 effect-three.types.box3 */
export interface Box3 {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** @hime5 effect-three.types.sphere */
export interface Sphere {
  readonly center: Vec3;
  readonly radius: number;
}

/** @hime5 effect-three.types.plane */
export interface Plane {
  readonly normal: Vec3;
  readonly constant: number;
}

/** @hime5 effect-three.types.frustum */
export type Frustum = readonly [Plane, Plane, Plane, Plane, Plane, Plane];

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
export type BufferUsage = "static-draw" | "dynamic-draw" | "stream-draw";

/** @hime5 effect-three.types.buffer-attribute */
export interface BufferAttribute {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly count: number;
  readonly usage: BufferUsage;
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
  readonly index: Option.Option<BufferAttribute>;
  readonly groups: readonly GeometryGroup[];
  readonly boundingBox: Option.Option<Box3>;
  readonly boundingSphere: Option.Option<Sphere>;
}

/** @hime5 effect-three.types.rgb-color */
export interface RgbColor {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

/** @hime5 effect-three.types.texture-wrap */
export type TextureWrapMode = "repeat" | "clamp-to-edge" | "mirrored-repeat";

/** @hime5 effect-three.types.texture-filter */
export type TextureFilterMode = "nearest" | "linear" | "linear-mipmap-linear";

/** @hime5 effect-three.types.texture-format */
export type TextureFormat =
  | "rgba8unorm"
  | "rgba16float"
  | "rgba32float"
  | "depth24plus"
  | "depth32float"
  | "r8unorm"
  | "rg16float"
  | "bc7-rgba-unorm"
  | "astc-4x4-unorm";

/** @hime5 effect-three.types.texture-kind */
export type TextureKind =
  | "2d"
  | "data"
  | "compressed"
  | "cube"
  | "3d"
  | "array"
  | "canvas"
  | "video"
  | "depth";

/** @hime5 effect-three.types.texture-color-space */
export type TextureColorSpace = "srgb" | "linear-srgb" | "display-p3" | "no-color-space";

/** @hime5 effect-three.types.texture-descriptor */
export interface TextureDescriptor {
  readonly id: string;
  readonly kind: TextureKind;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly colorSpace: TextureColorSpace;
  readonly wrapS: TextureWrapMode;
  readonly wrapT: TextureWrapMode;
  readonly wrapR: TextureWrapMode;
  readonly minFilter: TextureFilterMode;
  readonly magFilter: TextureFilterMode;
  readonly mipmaps: boolean;
  readonly anisotropy: number;
  readonly data: Option.Option<Float32Array>;
}

/** @hime5 effect-three.types.render-target-descriptor */
export interface RenderTargetDescriptor {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly samples: number;
  readonly colorCount: number;
  readonly format: TextureFormat;
  readonly hasDepth: boolean;
  readonly isCube: boolean;
  readonly isArray: boolean;
  readonly is3D: boolean;
}

/** @hime5 effect-three.types.tsl-type-tag */
export type TslTypeTag =
  | "float"
  | "int"
  | "uint"
  | "bool"
  | "vec2"
  | "vec3"
  | "vec4"
  | "mat3"
  | "mat4"
  | "void";

/** @hime5 effect-three.types.tsl-stage */
export type TslStage = "vertex" | "fragment" | "compute";

/** @hime5 effect-three.types.material-side */
export type MaterialSide = "front" | "back" | "double";

/** @hime5 effect-three.types.blending-mode */
export type BlendingMode = "none" | "normal" | "additive" | "subtractive" | "multiply";

/** @hime5 effect-three.types.material-kind */
export type MaterialKind =
  | "basic"
  | "lambert"
  | "phong"
  | "toon"
  | "normal"
  | "depth"
  | "matcap"
  | "shadow"
  | "sprite"
  | "points"
  | "line-basic"
  | "line-dashed"
  | "standard"
  | "physical"
  | "shader"
  | "raw-shader"
  | "node";

/** @hime5 effect-three.types.shadow-filter */
export type ShadowFilterKind = "basic" | "pcf" | "pcf-soft" | "vsm" | "csm" | "contact" | "custom";

/** @hime5 effect-three.types.shadow-config */
export interface ShadowConfig {
  readonly enabled: boolean;
  readonly filter: ShadowFilterKind;
  readonly mapSize: number;
  readonly bias: number;
  readonly normalBias: number;
  readonly radius: number;
  readonly near: number;
  readonly far: number;
  readonly cascadeCount: number;
  readonly customTag: Option.Option<string>;
}

/** @hime5 effect-three.types.light-kind */
export type LightKind =
  | "ambient"
  | "hemisphere"
  | "directional"
  | "point"
  | "spot"
  | "rect-area"
  | "probe";

/** @hime5 effect-three.types.light-descriptor */
export interface LightDescriptor {
  readonly id: string;
  readonly kind: LightKind;
  readonly color: RgbColor;
  readonly groundColor: RgbColor;
  readonly intensity: number;
  readonly position: Vec3;
  readonly target: Vec3;
  readonly distance: number;
  readonly decay: number;
  readonly angle: number;
  readonly penumbra: number;
  readonly width: number;
  readonly height: number;
  readonly shCoefficients: readonly number[];
  readonly shadow: ShadowConfig;
}

/** @hime5 effect-three.types.fog-kind */
export type FogKind = "linear" | "exp2";

/** @hime5 effect-three.types.fog-descriptor */
export interface FogDescriptor {
  readonly kind: FogKind;
  readonly color: RgbColor;
  readonly near: number;
  readonly far: number;
  readonly density: number;
}

/** @hime5 effect-three.types.backend-kind */
export type BackendKind = "webgpu" | "webgl2" | "headless";

/** @hime5 effect-three.types.tone-mapping-kind */
export type ToneMappingKind =
  | "none"
  | "linear"
  | "reinhard"
  | "cineon"
  | "aces-filmic"
  | "agx"
  | "neutral";

/** @hime5 effect-three.types.clock-mode */
export type ClockMode = "manual" | "fixed-step" | "animation-frame";

/** @hime5 effect-three.types.gpu-query-kind */
export type GpuQueryKind = "timestamp" | "occlusion";

/** @hime5 effect-three.types.xr-session-mode */
export type XrSessionMode = "inline" | "immersive-vr" | "immersive-ar";

/** @hime5 effect-three.types.render-stats */
export interface RenderStats {
  readonly frame: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly instances: number;
  readonly backend: BackendKind;
}

/** @hime5 effect-three.types.draw-command */
export interface DrawCommand {
  readonly id: string;
  readonly geometryId: string;
  readonly materialId: string;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly instanceCount: number;
  readonly firstInstance: number;
  readonly isBatched: boolean;
}

/** @hime5 effect-three.types.render-bundle */
export interface RenderBundleDescriptor {
  readonly id: string;
  readonly commands: readonly DrawCommand[];
  readonly colorFormat: TextureFormat;
  readonly depthFormat: TextureFormat;
  readonly sampleCount: number;
}

/** @hime5 effect-three.types.pass-kind */
export type PassKind =
  | "scene"
  | "bloom"
  | "fxaa"
  | "smaa"
  | "taa"
  | "traa"
  | "ssao"
  | "gtao"
  | "ssr"
  | "dof"
  | "motion-blur"
  | "outline"
  | "lut3d"
  | "film"
  | "vignette"
  | "color-grading"
  | "shader";

/** @hime5 effect-three.types.post-pass */
export interface PostPassDescriptor {
  readonly id: string;
  readonly kind: PassKind;
  readonly enabled: boolean;
  readonly strength: number;
  readonly threshold: number;
  readonly radius: number;
  readonly parameters: Readonly<Record<string, number>>;
}
