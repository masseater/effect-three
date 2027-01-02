import type { color, mat3Identity, vec2, vec3 } from "@effect-three/math/math";
import type { emitWgslExpr, tslVec3 } from "@effect-three/tsl/tsl";
import type { Option } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Mat3 = ReturnType<typeof mat3Identity>;
export type Vec3 = ReturnType<typeof vec3>;
export type RgbColor = ReturnType<typeof color>;
export type TslAstRef = Parameters<typeof emitWgslExpr>[0];

/** @hime5 effect-three.types.mutable-vec2 */
export interface MutableVec2 {
  x: number;
  y: number;
}

/** @hime5 effect-three.types.mutable-vec3 */
export interface MutableVec3 {
  x: number;
  y: number;
  zz: number;
}

/** @hime5 effect-three.types.mutable-rgb-color */
export interface MutableRgbColor {
  red: number;
  green: number;
  blue: number;
}

/** @hime5 effect-three.types.tsl-expr-like */
export interface TslExprLike {
  readonly ast: TslAstRef;
  readonly type?: string;
}

/** @hime5 effect-three.types.tsl-hook-input */
export type TslHookInput = string | TslExprLike | TslAstRef;

/** @hime5 effect-three.types.tsl-mrt-hook-input */
export type TslMrtHookInput =
  | TslHookInput
  | Readonly<{ readonly attachments: Readonly<Record<string, unknown>> }>
  | Readonly<{ readonly normal?: TslHookInput }>;

/** @hime5 effect-three.types.material-setup-context */
export interface MaterialSetupContext {
  readonly coordinateSystem?: string;
  readonly stage?: string;
  readonly sceneFogNode?: unknown;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/** @hime5 effect-three.types.material-draw-context */
export interface MaterialDrawContext {
  readonly frameId: number;
  readonly object?: unknown;
}

/** @hime5 effect-three.types.setup-position-hook */
export type SetupPositionHook = (context?: MaterialSetupContext) => TslHookInput | undefined;

/** @hime5 effect-three.types.setup-fog-hook */
export type SetupFogHook = (context: MaterialSetupContext, output: TslHookInput) => TslHookInput;

/** @hime5 effect-three.types.before-draw-hook */
export type BeforeDrawHook = (context: MaterialDrawContext) => void;

/** @hime5 effect-three.types.depth-func-mode */
export type DepthFuncMode =
  | "never"
  | "always"
  | "less"
  | "less-equal"
  | "equal"
  | "greater-equal"
  | "greater"
  | "not-equal";

/** @hime5 effect-three.types.stencil-op-mode */
export type StencilOpMode =
  | "keep"
  | "zero"
  | "replace"
  | "invert"
  | "increment-clamp"
  | "decrement-clamp"
  | "increment-wrap"
  | "decrement-wrap";

/** @hime5 effect-three.types.texture-wrap */
export type TextureWrapMode = "repeat" | "clamp-to-edge" | "mirrored-repeat";

/** @hime5 effect-three.types.texture-filter */
export type TextureFilterMode =
  | "nearest"
  | "nearest-mipmap-nearest"
  | "nearest-mipmap-linear"
  | "linear"
  | "linear-mipmap-linear"
  | "linear-mipmap-nearest";

/** @hime5 effect-three.types.texture-mapping */
export type TextureMapping =
  | "uv"
  | "cube-reflection"
  | "cube-refraction"
  | "equirectangular-reflection"
  | "equirectangular-refraction";

/** @hime5 effect-three.types.texel-channels */
export type TexelChannels = "r" | "rg" | "rgb" | "rgba";

/** @hime5 effect-three.types.texel-element */
export type TexelElement =
  | "8unorm"
  | "8snorm"
  | "8uint"
  | "8sint"
  | "16unorm"
  | "16snorm"
  | "16uint"
  | "16sint"
  | "16float"
  | "32uint"
  | "32sint"
  | "32float";

/** @hime5 effect-three.types.packed-texture-format */
export type PackedTextureFormat =
  | "a8unorm"
  | "rgba4unorm"
  | "rgb5a1unorm"
  | "rgb9e5ufloat"
  | "rg11b10ufloat";

/** @hime5 effect-three.types.depth-texture-format */
export type DepthTextureFormat =
  | "depth16unorm"
  | "depth24plus"
  | "depth24plus-stencil8"
  | "depth32float"
  | "depth32float-stencil8";

/** @hime5 effect-three.types.astc-block */
export type AstcBlock =
  | "4x4"
  | "5x4"
  | "5x5"
  | "6x5"
  | "6x6"
  | "8x5"
  | "8x6"
  | "8x8"
  | "10x5"
  | "10x6"
  | "10x8"
  | "10x10"
  | "12x10"
  | "12x12";

/** @hime5 effect-three.types.block-texture-format */
export type BlockTextureFormat =
  | "bc1-rgb-unorm"
  | "bc1-rgba-unorm"
  | "bc2-rgba-unorm"
  | "bc3-rgba-unorm"
  | "bc4-r-unorm"
  | "bc4-r-snorm"
  | "bc5-rg-unorm"
  | "bc5-rg-snorm"
  | "bc6h-rgb-ufloat"
  | "bc6h-rgb-float"
  | "bc7-rgba-unorm"
  | "etc2-rgb8unorm"
  | "etc2-rgba8unorm"
  | "eac-r11unorm"
  | "eac-r11snorm"
  | "eac-rg11unorm"
  | "eac-rg11snorm"
  | "pvrtc1-2bpp-rgb-unorm"
  | "pvrtc1-4bpp-rgb-unorm"
  | "pvrtc1-2bpp-rgba-unorm"
  | "pvrtc1-4bpp-rgba-unorm"
  | `astc-${AstcBlock}-unorm`;

/** @hime5 effect-three.types.texture-format */
export type TextureFormat =
  | `${TexelChannels}${TexelElement}`
  | PackedTextureFormat
  | DepthTextureFormat
  | BlockTextureFormat;

export type StoredTextureFormat = Exclude<
  TextureFormat,
  | `rgb${TexelElement}`
  | `${TexelChannels}${"16unorm" | "16snorm"}`
  | "a8unorm"
  | "rgba4unorm"
  | "rgb5a1unorm"
>;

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
  | "depth"
  | "storage";

/** @hime5 effect-three.types.texture-color-space */
export type TextureColorSpace = "srgb" | "linear-srgb" | "display-p3" | "no-color-space";

/** @hime5 effect-three.types.texture-data-array */
export type TextureDataArray =
  | Uint8Array
  | Uint8ClampedArray
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array;

/** @hime5 effect-three.types.texture-level */
export interface TextureLevel {
  readonly width: number;
  readonly height: number;
  readonly data: TextureDataArray;
}

/** @hime5 effect-three.types.canvas-texture-source */
export interface CanvasTextureSource {
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.types.texture-descriptor */
export interface TextureDescriptor {
  readonly id: string;
  readonly kind: TextureKind;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly colorSpace: TextureColorSpace;
  readonly mapping: TextureMapping;
  readonly wrapS: TextureWrapMode;
  readonly wrapT: TextureWrapMode;
  readonly wrapR: TextureWrapMode;
  readonly minFilter: TextureFilterMode;
  readonly magFilter: TextureFilterMode;
  readonly mipmaps: boolean;
  readonly anisotropy: number;
  readonly data: Option.Option<TextureDataArray>;
  readonly levels: readonly TextureLevel[];
  readonly compareFunction: Option.Option<DepthFuncMode>;
  readonly flipY: boolean;
  readonly premultiplyAlpha: boolean;
  readonly channel: number;
  readonly uvMatrix: Mat3;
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

/** @hime5 effect-three.types.material-side */
export type MaterialSide = "front" | "back" | "double";

/** @hime5 effect-three.types.blending-mode */
export type BlendingMode = "none" | "normal" | "additive" | "subtractive" | "multiply" | "custom";

/** @hime5 effect-three.types.blend-equation-mode */
export type BlendEquationMode = "add" | "subtract" | "reverse-subtract" | "min" | "max";

/** @hime5 effect-three.types.blend-factor-mode */
export type BlendFactorMode =
  | "zero"
  | "one"
  | "src-color"
  | "one-minus-src-color"
  | "src-alpha"
  | "one-minus-src-alpha"
  | "dst-alpha"
  | "one-minus-dst-alpha"
  | "dst-color"
  | "one-minus-dst-color"
  | "src-alpha-saturate"
  | "constant-color"
  | "one-minus-constant-color"
  | "constant-alpha"
  | "one-minus-constant-alpha";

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
export type ShadowFilterKind = "basic" | "pcf" | "vsm";

/** @hime5 effect-three.types.shadow-frustum-bounds */
export interface ShadowFrustumBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  nearPlane: number;
  farPlane: number;
}

export type ReadonlyShadowFrustumBounds = Readonly<ShadowFrustumBounds>;

/** @hime5 effect-three.types.shadow-map-size */
export interface ShadowMapSize {
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.types.shadow-config */
export interface ShadowConfig {
  readonly enabled: boolean;
  readonly filter: ShadowFilterKind;
  readonly mapSize: ShadowMapSize;
  readonly depthFormat: TextureFormat;
  readonly bias: number;
  readonly normalBias: number;
  readonly radius: number;
  readonly intensity: number;
  readonly blurSamples: number;
  readonly frustum: ReadonlyShadowFrustumBounds;
  readonly focus: number;
  readonly aspect: number;
  readonly layer: number;
  readonly shadowNode: Option.Option<TslHookInput>;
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

/** @hime5 effect-three.types.spot-projection */
export interface SpotProjection {
  readonly shape: "cone" | "profile" | "frame";
  readonly profile: Option.Option<object>;
  readonly tint: Option.Option<(coord: ReturnType<typeof tslVec3>) => ReturnType<typeof tslVec3>>;
}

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
  readonly up: Vec3;
  readonly projection: Option.Option<SpotProjection>;
  readonly areaTable: Option.Option<() => TextureDescriptor>;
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
