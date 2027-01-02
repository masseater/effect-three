import type { vec3 } from "@effect-three/math/math";
import type { fog } from "@effect-three/shading/lights";
import type { normalizeTslHook } from "@effect-three/shading/materials";
import type { createCubeRenderTarget } from "@effect-three/shading/textures";
import type { boxGeometry } from "@effect-three/spatial/geometry";

export type Vec3 = ReturnType<typeof vec3>;

export type TslHookInput = Parameters<typeof normalizeTslHook>[0];

export type FogDescriptor = ReturnType<typeof fog>;

export type BufferGeometry = ReturnType<typeof boxGeometry>;

export type BufferAttribute = BufferGeometry["attributes"][string];

export type AttributeStepMode = NonNullable<BufferAttribute["stepMode"]>;

export type CubeRenderTargetHandle = ReturnType<typeof createCubeRenderTarget>;

/** @hime5 effect-three.types.draw-primitive-topology */
export type DrawPrimitiveTopology = "triangle-list" | "line-list" | "line-strip" | "point-list";

/** @hime5 effect-three.types.resource-log-entry */
export interface ResourceLogEntry {
  readonly type: string;
  readonly name: string;
}

/** @hime5 effect-three.types.frame-info */
export interface FrameInfo {
  readonly frame: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly instances: number;
  readonly resourceLog: readonly ResourceLogEntry[];
}

/** @hime5 effect-three.types.device-lost-info */
export interface DeviceLostInfo {
  readonly reason: string;
  readonly message: string;
}

/** @hime5 effect-three.types.render-inspector */
export interface RenderInspector {
  readonly beginRender?: () => void;
  readonly finishRender?: () => void;
}

/** @hime5 effect-three.types.pass-timing-entry */
export interface PassTimingEntry {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly startMs: number;
  readonly deltaMs: number;
}

/** @hime5 effect-three.types.profile-result */
export interface ProfileResult {
  readonly totalMs: number;
  readonly passes: readonly PassTimingEntry[];
}
