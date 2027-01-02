import { mat4Identity, mat4Multiply } from "@effect-three/math/math";
import type { quatFromEuler } from "@effect-three/math/math";
import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_X_ROW_W,
  COLUMN_X_ROW_X,
  COLUMN_X_ROW_Y,
  COLUMN_X_ROW_Z,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_W,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  MAT4_SIZE,
  NOTHING,
  STEP,
  WHOLE,
} from "@effect-three/numbers";
import type { cullingFrustum } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate } from "effect";

import { isMutableCamera, readCameraState } from "#/camera/index.ts";
import type { createPipeline } from "#/postprocessing/index.ts";
import type {
  BufferAttribute,
  BufferGeometry,
  ClipPlanes,
  CubeRenderTargetHandle,
  DrawPrimitiveTopology,
  FogDescriptor,
  TslHookInput,
  Vec3,
} from "#/renderer/contract.ts";
import { isTslHookValue } from "#/renderer/material-hooks/index.ts";
import type {
  BlendEquationMode,
  CameraInput,
  CameraState,
  DepthFuncMode,
  DirectOutput,
  DirectionalShadowCasterHandle,
  LightInput,
  Mat4,
  MaterialDescriptor,
  MaterialInput,
  MutableObject3D,
  RgbColor,
  SceneGraphInput,
  TextureFilterMode,
  TextureFormat,
  TextureInput,
} from "#/types.ts";

import { readSceneFog } from "./scene-fog.ts";
import type { LiveFog } from "./scene-fog.ts";

/** @hime5 effect-three.renderer.scene-types.gpu-tex-format */
export type WebGpuTextureFormat =
  | Extract<TextureFormat, GPUTextureFormat>
  | Extract<GPUTextureFormat, `${TextureFormat}-srgb`>
  | "bgra8unorm"
  | "bgra8unorm-srgb";

export type SrgbTextureFormat = Extract<WebGpuTextureFormat, `${string}-srgb`>;

/** @hime5 effect-three.renderer.scene-types.gpu-cull-mode */
export type WebGpuCullMode = "none" | "front" | "back";

/** @hime5 effect-three.renderer.scene-types.gpu-index-format */
export type WebGpuIndexFormat = "uint32";

export type WebGpuFilterMode = Extract<TextureFilterMode, "nearest" | "linear">;

/** @hime5 effect-three.renderer.scene-types.gpu-address-mode */
export type WebGpuAddressMode = "clamp-to-edge" | "repeat" | "mirror-repeat";

/** @hime5 effect-three.renderer.scene-types.gpu-blend-factor */
export type WebGpuBlendFactor =
  | "zero"
  | "one"
  | "src"
  | "one-minus-src"
  | "src-alpha"
  | "one-minus-src-alpha"
  | "dst"
  | "one-minus-dst"
  | "dst-alpha"
  | "one-minus-dst-alpha"
  | "src-alpha-saturated"
  | "constant"
  | "one-minus-constant";

/** @hime5 effect-three.renderer.scene-types.gpu-blend-component */
interface WebGpuBlendComponent {
  readonly operation?: BlendEquationMode;
  readonly srcFactor?: WebGpuBlendFactor;
  readonly dstFactor?: WebGpuBlendFactor;
}

/** @hime5 effect-three.renderer.scene-types.gpu-blend-state */
export interface WebGpuBlendState {
  readonly color: WebGpuBlendComponent;
  readonly alpha: WebGpuBlendComponent;
}

/** @hime5 effect-three.renderer.scene-types.gpu-color-target */
export interface WebGpuColorTargetState {
  readonly format: WebGpuTextureFormat;
  readonly blend?: WebGpuBlendState;
  readonly writeMask?: number;
}

/** @hime5 effect-three.renderer.scene-types.gpu-tex-view-dim */
type WebGpuTextureViewDimension = "1d" | "2d" | "2d-array" | "cube" | "cube-array" | "3d";

/** @hime5 effect-three.renderer.scene-types.gpu-tex-view-desc */
export interface WebGpuTextureViewDescriptor {
  readonly label?: string;
  readonly format?: WebGpuTextureFormat;
  readonly dimension?: WebGpuTextureViewDimension;
  readonly aspect?: "all" | "stencil-only" | "depth-only";
  readonly baseMipLevel?: number;
  readonly mipLevelCount?: number;
  readonly baseArrayLayer?: number;
  readonly arrayLayerCount?: number;
}

/** @hime5 effect-three.renderer.scene-types.gpu-shader-desc */
export interface WebGpuShaderModuleDescriptor {
  readonly label?: string;
  readonly code: string;
}

/** @hime5 effect-three.renderer.scene-types.gpu-buffer-desc */
export interface WebGpuBufferDescriptor {
  readonly label?: string;
  readonly size: number;
  readonly usage: number;
  readonly mappedAtCreation?: boolean;
}

/** @hime5 effect-three.renderer.scene-types.gpu-extent-3d */
type WebGpuExtent3D =
  | readonly [number, number?, number?]
  | Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>;

/** @hime5 effect-three.renderer.scene-types.gpu-tex-desc */
export interface WebGpuTextureDescriptor {
  readonly label?: string;
  readonly size: WebGpuExtent3D;
  readonly format: WebGpuTextureFormat;
  readonly usage: number;
  readonly mipLevelCount?: number;
  readonly sampleCount?: number;
  readonly dimension?: Extract<WebGpuTextureViewDimension, "1d" | "2d" | "3d">;
}

/** @hime5 effect-three.renderer.scene-types.gpu-sampler-desc */
export interface WebGpuSamplerDescriptor {
  readonly label?: string;
  readonly addressModeU?: WebGpuAddressMode;
  readonly addressModeV?: WebGpuAddressMode;
  readonly addressModeW?: WebGpuAddressMode;
  readonly magFilter?: WebGpuFilterMode;
  readonly minFilter?: WebGpuFilterMode;
  readonly mipmapFilter?: WebGpuFilterMode;
  readonly lodMinClamp?: number;
  readonly lodMaxClamp?: number;
  readonly compare?: DepthFuncMode;
  readonly maxAnisotropy?: number;
}

/** @hime5 effect-three.renderer.scene-types.canvas-surface */
export interface CanvasSurface {
  readonly width: number;
  readonly height: number;
  readonly getContext: (contextId: string, options?: Readonly<Record<string, unknown>>) => unknown;
}

/** @hime5 effect-three.renderer.scene-types.canvas-target-handle */
export interface CanvasTargetHandle {
  readonly id: string;
  readonly domElement: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly disposed: boolean;
  readonly setSize: (width: number, height: number, updateStyle?: boolean) => void;
  readonly setPixelRatio: (ratio: number) => void;
  readonly dispose: () => void;
}

/** @hime5 effect-three.renderer.scene-types.scene-environment */
export interface SceneEnvironment {
  readonly map: NonNullable<MaterialDescriptor["envMap"]>;
  readonly intensity?: number;
  readonly rotation?: Parameters<typeof quatFromEuler>[0];
}

/** @hime5 effect-three.renderer.scene-types.scene-render-input */
export interface SceneRenderInput {
  readonly scene: SceneGraphInput;
  readonly camera: CameraInput;
  readonly materials: Readonly<Record<string, MaterialInput>>;
  readonly lights?: readonly LightInput[];
  readonly textures?: Readonly<Record<string, TextureInput>>;
  readonly environment?: SceneEnvironment;
  readonly clearColor?: RgbColor;
  readonly clearAlpha?: number;
  readonly clearsAlways?: boolean;
  readonly postPipeline?: ReturnType<typeof createPipeline>;
  readonly cameraLayers?: number;
  readonly fog?: FogDescriptor;
  readonly sceneFogNode?: TslHookInput;
  readonly shadowCasters?: readonly DirectionalShadowCasterHandle[];
  readonly backdrop?: SceneDrawItem;
  readonly directOutput?: DirectOutput;
}

/** @hime5 effect-three.renderer.scene-types.pixel-read-region */
export interface PixelReadRegion {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

/** @hime5 effect-three.renderer.scene-types.pmrem-options */
export interface PmremOptions {
  readonly sigma?: number;
  readonly near?: number;
  readonly far?: number;
  readonly size?: number;
  readonly position?: Vec3;
  readonly target?: CubeRenderTargetHandle;
}

/** @hime5 effect-three.renderer.scene-collect.draw-range-slice */
export interface DrawRangeSlice {
  readonly start: number;
  readonly count: number;
  readonly instanceCount: number;
}

/** @hime5 effect-three.renderer.scene-collect.sprite-center */
export const SPRITE_CENTER = { x: 0.5, y: 0.5 } as const;

/** @hime5 effect-three.renderer.scene-collect.draw-item */
export interface SceneDrawItem {
  readonly geometry: BufferGeometry;
  readonly geometryKey?: object;
  readonly material: MaterialDescriptor;
  readonly modelMatrix: Mat4;
  readonly indexStart: number;
  readonly indexCount: number;
  readonly hasExplicitRange: boolean;
  readonly instanceCount: number;
  readonly instanceMatrices?: Float32Array;
  readonly instanceColor?: InstanceColor;
  readonly multiRanges?: readonly DrawRangeSlice[];
  readonly topology: DrawPrimitiveTopology;
  readonly objectKind: string;
  readonly center?: Readonly<{ x: number; y: number }>;
  readonly renderOrder: number;
  readonly groupOrder?: number;
  readonly clipping?: ClipPlanes;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly sourceObject?: unknown;
  readonly bundle?: object;
}

/** @hime5 effect-three.renderer.scene-collect.instance-color */
export interface InstanceColor {
  readonly source: object;
  readonly attribute: BufferAttribute;
}

/** @hime5 effect-three.renderer.scene-collect.caster-rule */
export type CasterRule = "any" | "casting" | "casting-or-receiving";

export const followsCasterRule = (
  rule: CasterRule,
  node: Readonly<{ castShadow?: unknown; receiveShadow?: unknown }>,
): boolean =>
  rule === "any" ||
  node.castShadow === true ||
  (rule === "casting-or-receiving" && node.receiveShadow === true);

type FrustumTest = ReturnType<typeof cullingFrustum>;

/** @hime5 effect-three.renderer.scene-collect.mutable-visit-ctx */
export interface MutableVisitContext {
  readonly materials: Readonly<Record<string, MaterialInput>>;
  readonly camera: CameraInput;
  readonly layersMask: number;
  readonly casters: CasterRule;
  readonly sceneRoot: unknown;
  readonly frustum: Option.Option<FrustumTest>;
  readonly groupOrder: number;
  readonly clipping: ClipPlanes;
  readonly recordings: Option.Option<DrawRecordings>;
}

/** @hime5 effect-three.renderer.scene-collect.draw-record */
export interface DrawRecord {
  readonly version: number;
  readonly draws: readonly SceneDrawItem[];
  readonly reread: () => readonly SceneDrawItem[];
}

/** @hime5 effect-three.renderer.scene-collect.draw-recordings */
export interface DrawRecordings {
  readonly recall: (bundle: object) => Option.Option<DrawRecord>;
  readonly keep: (bundle: object, record: DrawRecord) => void;
}

/** @hime5 effect-three.renderer.scene-collect.node-probe */
export interface MutableNodeProbe {
  readonly kind?: unknown;
  readonly visible?: unknown;
  readonly layers?: unknown;
  readonly renderOrder?: unknown;
  readonly castShadow?: unknown;
  readonly receiveShadow?: unknown;
  readonly matrixWorld?: unknown;
  readonly geometry?: unknown;
  readonly material?: unknown;
  readonly children?: unknown;
  readonly count?: unknown;
  readonly center?: unknown;
  readonly instanceMatrix?: unknown;
  readonly instanceColor?: unknown;
  readonly ranges?: unknown;
  readonly isGroup?: unknown;
  readonly isClippingGroup?: unknown;
  readonly isBundleGroup?: unknown;
  readonly isStatic?: unknown;
  readonly version?: unknown;
  readonly clippingPlanes?: unknown;
  readonly enabled?: unknown;
  readonly clipIntersection?: unknown;
  readonly clipShadows?: unknown;
  readonly isMesh?: unknown;
  readonly isLineSegments?: unknown;
  readonly isInstancedMesh?: unknown;
  readonly isMultiDrawMesh?: unknown;
  readonly isLod?: unknown;
  readonly update?: (camera: Exclude<CameraInput, CameraState>) => unknown;
  readonly frustumCulled?: unknown;
  readonly intersectsFrustum?: (frustum: FrustumTest) => unknown;
  readonly getBeforeRender?: () => unknown;
  readonly resolveRanges?: (camera: Exclude<CameraInput, CameraState>) => unknown;
}

export const isNodeProbe = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is MutableNodeProbe => !("children" in val) || EffArray.isArray(val.children),
);

export const normalizeCameraInput = (
  cam: CameraInput,
  explicitLayers?: number,
): Readonly<{ state: CameraState; layersMask: number }> => {
  if (isMutableCamera(cam)) {
    return { state: readCameraState(cam), layersMask: explicitLayers ?? cam.layers.mask };
  }
  return { state: cam, layersMask: explicitLayers ?? WHOLE };
};

export const isMutableSceneGraph = (scene: SceneGraphInput): scene is MutableObject3D =>
  "isObject3D" in scene && scene.isObject3D;

export const readSceneFogNode = (
  { scene, sceneFogNode, fog }: Pick<SceneRenderInput, "scene" | "sceneFogNode" | "fog">,
  liveFog: LiveFog,
): Option.Option<TslHookInput> => {
  if (Predicate.isNotUndefined(sceneFogNode)) {
    return Option.some(sceneFogNode);
  }
  if ("fogNode" in scene && Option.isOption(scene.fogNode) && Option.isSome(scene.fogNode)) {
    const val: unknown = scene.fogNode.value;
    if (isTslHookValue(val)) {
      return Option.some(val);
    }
  }
  return Option.map(readSceneFog(scene, fog), (descriptor) => liveFog.nodeOf(descriptor));
};

const readMatEntry = (el: Float32Array, fallback: Mat4, idx: number): number =>
  el[idx] ?? fallback[idx] ?? NOTHING;

export const float32ToMat4 = (el: Float32Array): Mat4 => {
  const id = mat4Identity();
  return [
    readMatEntry(el, id, COLUMN_X_ROW_X),
    readMatEntry(el, id, COLUMN_X_ROW_Y),
    readMatEntry(el, id, COLUMN_X_ROW_Z),
    readMatEntry(el, id, COLUMN_X_ROW_W),
    readMatEntry(el, id, COLUMN_Y_ROW_X),
    readMatEntry(el, id, COLUMN_Y_ROW_Y),
    readMatEntry(el, id, COLUMN_Y_ROW_Z),
    readMatEntry(el, id, COLUMN_Y_ROW_W),
    readMatEntry(el, id, COLUMN_Z_ROW_X),
    readMatEntry(el, id, COLUMN_Z_ROW_Y),
    readMatEntry(el, id, COLUMN_Z_ROW_Z),
    readMatEntry(el, id, COLUMN_Z_ROW_W),
    readMatEntry(el, id, COLUMN_W_ROW_X),
    readMatEntry(el, id, COLUMN_W_ROW_Y),
    readMatEntry(el, id, COLUMN_W_ROW_Z),
    readMatEntry(el, id, COLUMN_W_ROW_W),
  ];
};

export const packMat4ListToFloat32 = (mats: readonly Mat4[]): Float32Array => {
  const out = new Float32Array(mats.length * MAT4_SIZE);
  for (let idx = 0; idx < mats.length; idx += STEP) {
    const mat = mats[idx];
    if (Predicate.isNotUndefined(mat)) {
      out.set(mat, idx * MAT4_SIZE);
    }
  }
  return out;
};

export const multiplyInstanceMatrix = (world: Mat4, instSlice: Float32Array, idx: number): Mat4 =>
  mat4Multiply(world, float32ToMat4(instSlice.subarray(idx * MAT4_SIZE, (idx + STEP) * MAT4_SIZE)));

export const readWorldMatrixOfNode = (node: MutableNodeProbe): Mat4 => {
  const { matrixWorld } = node;
  if (Predicate.isObject(matrixWorld) && matrixWorld["elements"] instanceof Float32Array) {
    return float32ToMat4(matrixWorld["elements"]);
  }
  return mat4Identity();
};
