import type { color, mat3Identity } from "@effect-three/math/math";
import type { texture2D } from "@effect-three/shading/textures";

export type Mat3 = ReturnType<typeof mat3Identity>;
export type RgbColor = ReturnType<typeof color>;
export type TextureFormat = ReturnType<typeof texture2D>["format"];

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
