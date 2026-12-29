import type { color, vec2, vec3 } from "@effect-three/math/math";
import type { Option } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Vec3 = ReturnType<typeof vec3>;
export type RgbColor = ReturnType<typeof color>;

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
