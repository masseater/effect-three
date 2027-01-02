import type { vec3 } from "@effect-three/math/math";
import type { fog } from "@effect-three/shading/lights";
import type { normalizeTslHook } from "@effect-three/shading/materials";
import type { boxGeometry } from "@effect-three/spatial/geometry";
import type { tslUniform } from "@effect-three/tsl/tsl";

import type { MaterialDescriptor } from "#/types.ts";

export type { CubeRenderTargetHandle } from "#/types.ts";

export type Vec3 = ReturnType<typeof vec3>;

export type TslHookInput = Parameters<typeof normalizeTslHook>[0];

export type FogDescriptor = ReturnType<typeof fog>;

export type BufferGeometry = ReturnType<typeof boxGeometry>;

export type BufferAttribute = BufferGeometry["attributes"][string];

export type AttributeStepMode = NonNullable<BufferAttribute["stepMode"]>;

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

/** @hime5 effect-three.renderer.contract.clear-parts */
export interface ClearParts {
  readonly isPaused?: boolean;
  readonly color: boolean;
  readonly depth: boolean;
  readonly stencil: boolean;
}

/** @hime5 effect-three.renderer.contract.sorted-draw */
export interface SortedDraw {
  readonly groupOrder: number;
  readonly renderOrder: number;
  readonly depth: number;
  readonly object: unknown;
  readonly material: MaterialDescriptor;
}

/** @hime5 effect-three.renderer.contract.draw-sort */
export type DrawSort = (left: SortedDraw, right: SortedDraw) => number;

/** @hime5 effect-three.renderer.contract.draw-order */
export interface DrawOrder {
  readonly isSorted?: boolean;
  readonly solid?: DrawSort;
  readonly blended?: DrawSort;
}

export type ClipCut = ReturnType<typeof tslUniform<readonly [number, number, number, number]>>;

/** @hime5 effect-three.renderer.contract.clip-planes */
export interface ClipPlanes {
  readonly unions: readonly ClipCut[];
  readonly intersections: readonly ClipCut[];
}
