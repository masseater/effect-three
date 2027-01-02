import { mat4Identity, mat4Multiply } from "@effect-three/math/math";
import type { quatFromEuler } from "@effect-three/math/math";
import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  HALF,
  NINE,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/numbers";
import type { cullingFrustum } from "@effect-three/spatial/scene";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Predicate,
  String as EffString,
} from "effect";

import { isMutableCamera, readCameraState } from "#/camera/index.ts";
import type { createPipeline } from "#/postprocessing/index.ts";
import type {
  FogDescriptor,
  BlendEquationMode,
  BufferAttribute,
  BufferGeometry,
  CameraInput,
  CameraState,
  CubeRenderTargetHandle,
  DepthFuncMode,
  DirectionalShadowCasterHandle,
  DrawPrimitiveTopology,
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
  TslHookInput,
  Vec3,
} from "#/types.ts";

import { isTslHookValue } from "./material-tsl-hooks.ts";
import { fogNodeOf, readSceneFog } from "./scene-fog.ts";
import { FIRST_EXTRA_ATTR_LOCATION } from "./vertex-layout.ts";
import type { ExtraVertexAttribute, VertexAttributeFormat } from "./vertex-layout.ts";

/** @hime5 effect-three.renderer.scene-types.gpu-tex-format */
export type WebGpuTextureFormat =
  | Extract<TextureFormat, GPUTextureFormat>
  | Extract<GPUTextureFormat, `${TextureFormat}-srgb`>
  | "bgra8unorm"
  | "bgra8unorm-srgb";

export type SrgbTextureFormat = Extract<WebGpuTextureFormat, `${string}-srgb`>;

/** @hime5 effect-three.renderer.scene-types.gpu-cull-mode */
export type WebGpuCullMode = "none" | "front" | "back";

/** @hime5 effect-three.renderer.scene-types.gpu-compare-fn */
export type WebGpuCompareFunction = DepthFuncMode;

/** @hime5 effect-three.renderer.scene-types.gpu-index-format */
export type WebGpuIndexFormat = "uint32";

export type WebGpuFilterMode = Extract<TextureFilterMode, "nearest" | "linear">;

/** @hime5 effect-three.renderer.scene-types.gpu-address-mode */
export type WebGpuAddressMode = "clamp-to-edge" | "repeat" | "mirror-repeat";

/** @hime5 effect-three.renderer.scene-types.gpu-blend-op */
export type WebGpuBlendOperation = BlendEquationMode;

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
  readonly operation?: WebGpuBlendOperation;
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
  readonly compare?: WebGpuCompareFunction;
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
  readonly postPipeline?: ReturnType<typeof createPipeline>;
  readonly cameraLayers?: number;
  readonly fog?: FogDescriptor;
  readonly sceneFogNode?: TslHookInput;
  readonly shadowCasters?: readonly DirectionalShadowCasterHandle[];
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
export const SPRITE_CENTER = { x: HALF, y: HALF } as const;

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
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly sourceObject?: unknown;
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

export const isNodeProbe = (val: unknown): val is MutableNodeProbe => Predicate.isObject(val);

export const normalizeCameraInput = (
  cam: CameraInput,
  explicitLayers?: number,
): Readonly<{ state: CameraState; layersMask: number }> => {
  if (isMutableCamera(cam)) {
    return { state: readCameraState(cam), layersMask: explicitLayers ?? cam.layers.mask };
  }
  return { state: cam, layersMask: explicitLayers ?? ONE };
};

export const isMutableSceneGraph = (scene: SceneGraphInput): scene is MutableObject3D =>
  "isObject3D" in scene && scene.isObject3D;

export const readSceneFogNode = ({
  scene,
  sceneFogNode,
  fog,
}: Pick<SceneRenderInput, "scene" | "sceneFogNode" | "fog">): TslHookInput | undefined => {
  if (Predicate.isNotUndefined(sceneFogNode)) {
    return sceneFogNode;
  }
  if ("fogNode" in scene && Option.isOption(scene.fogNode) && Option.isSome(scene.fogNode)) {
    const val: unknown = scene.fogNode.value;
    if (isTslHookValue(val)) {
      return val;
    }
  }
  return readSceneFog(scene, fog).pipe(Option.map(fogNodeOf), Option.getOrUndefined);
};

const readMatEntry = (el: Float32Array, fallback: Mat4, idx: number): number =>
  el[idx] ?? fallback[idx] ?? ZERO;

export const float32ToMat4 = (el: Float32Array): Mat4 => {
  const id = mat4Identity();
  return [
    readMatEntry(el, id, ZERO),
    readMatEntry(el, id, ONE),
    readMatEntry(el, id, TWO),
    readMatEntry(el, id, THREE),
    readMatEntry(el, id, FOUR),
    readMatEntry(el, id, FIVE),
    readMatEntry(el, id, SIX),
    readMatEntry(el, id, SEVEN),
    readMatEntry(el, id, EIGHT),
    readMatEntry(el, id, NINE),
    readMatEntry(el, id, TEN),
    readMatEntry(el, id, ELEVEN),
    readMatEntry(el, id, TWELVE),
    readMatEntry(el, id, THIRTEEN),
    readMatEntry(el, id, FOURTEEN),
    readMatEntry(el, id, FIFTEEN),
  ];
};

export const packMat4ListToFloat32 = (mats: readonly Mat4[]): Float32Array => {
  const out = new Float32Array(mats.length * SIXTEEN);
  for (let idx = ZERO; idx < mats.length; idx += ONE) {
    const mat = mats[idx];
    if (Predicate.isNotUndefined(mat)) {
      out.set(mat, idx * SIXTEEN);
    }
  }
  return out;
};

export const multiplyInstanceMatrix = (world: Mat4, instSlice: Float32Array, idx: number): Mat4 =>
  mat4Multiply(world, float32ToMat4(instSlice.subarray(idx * SIXTEEN, (idx + ONE) * SIXTEEN)));

/** @hime5 effect-three.renderer.scene-collect-helpers.inst-loc-range */
const INST_LOC_RANGE = { minimum: 12, maximum: 15 } as const;

/** @hime5 effect-three.renderer.scene-collect-helpers.synth-attr-specs */
const SYNTH_ATTR_SPECS: Readonly<
  Record<string, readonly [VertexAttributeFormat, number, string, string, boolean]>
> = {
  float: ["float32", ONE, "f32", "float", false],
  vec2: ["float32x2", TWO, "vec2<f32>", "vec2", false],
  vec3: ["float32x3", THREE, "vec3<f32>", "vec3", false],
  vec4: ["float32x4", FOUR, "vec4<f32>", "vec4", false],
  int: ["sint32", ONE, "i32", "int", true],
  uint: ["uint32", ONE, "u32", "uint", true],
  ivec2: ["sint32x2", TWO, "vec2<i32>", "ivec2", true],
  uvec2: ["uint32x2", TWO, "vec2<u32>", "uvec2", true],
  uvec3: ["uint32x3", THREE, "vec3<u32>", "uvec3", true],
};

const makeSyntheticAttr = (name: string, tag: string, loc: number): ExtraVertexAttribute => {
  const [gpuFormat, itemSize, wgslType, glslType, isInteger] = SYNTH_ATTR_SPECS[tag] ?? [
    "float32x3",
    THREE,
    "vec3<f32>",
    "vec3",
    false,
  ];
  return {
    name,
    location: loc,
    itemSize,
    normalized: false,
    stepMode: "vertex",
    array: new Float32Array(ZERO),
    gpuFormat,
    wgslType,
    glslType,
    isInteger,
    byteStride: itemSize * FOUR,
    version: ZERO,
    updateRanges: [],
  };
};

const collectExistingAttrSets = (
  extras: readonly ExtraVertexAttribute[],
): Readonly<{ byName: Set<string>; usedLocs: Set<number> }> => {
  const byName = new Set<string>();
  const usedLocs = new Set<number>();
  for (const item of extras) {
    byName.add(item.name);
    usedLocs.add(item.location);
  }
  return { byName, usedLocs };
};

const nextFreeLocation = (usedLocs: ReadonlySet<number>): number => {
  let loc = FIRST_EXTRA_ATTR_LOCATION;
  while (usedLocs.has(loc) || EffNumber.between(INST_LOC_RANGE)(loc)) {
    loc += ONE;
  }
  return loc;
};

const absentAttr = (attr: ExtraVertexAttribute, isComplete: boolean): ExtraVertexAttribute => {
  if (!isComplete) {
    return attr;
  }
  return { ...attr, fallback: Number(EffString.startsWith("color")(attr.name)) };
};

const widenAttr = (
  attr: ExtraVertexAttribute,
  attrTypes: ReadonlyMap<string, string>,
): ExtraVertexAttribute => {
  if (attr.isInteger || attrTypes.get(attr.name) !== "vec4") {
    return attr;
  }
  return { ...attr, wgslType: "vec4<f32>", glslType: "vec4" };
};

export const buildMergedExtraAttrs = (
  extras: readonly ExtraVertexAttribute[],
  attrTypes: ReadonlyMap<string, string>,
  isComplete = false,
): readonly ExtraVertexAttribute[] => {
  const out = EffArray.map((attr: ExtraVertexAttribute) => widenAttr(attr, attrTypes))(extras);
  const { byName, usedLocs } = collectExistingAttrSets(extras);
  for (const [name, tag] of attrTypes.entries()) {
    if (!byName.has(name)) {
      const loc = nextFreeLocation(usedLocs);
      usedLocs.add(loc);
      out.push(absentAttr(makeSyntheticAttr(name, tag, loc), isComplete));
    }
  }
  return out;
};
