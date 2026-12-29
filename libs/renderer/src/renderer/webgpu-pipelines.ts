import {
  FIFTEEN,
  FOURTEEN,
  ONE,
  SIXTEEN,
  THIRTEEN,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Option, Predicate, String as EffString } from "effect";

import type {
  DrawPrimitiveTopology,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureDescriptor,
  TextureHandleLike,
  ToneMappingKind,
  TslHookInput,
} from "#/types.ts";

import { compileMaterialShaders } from "./material-shaders.ts";
import type { CompiledMaterialShaders, MaterialShaderSpec } from "./material-shaders.ts";
import { computeMaterialHooksKey } from "./material-tsl-aliases.ts";
import type { PrewarmController } from "./prewarm.ts";
import type {
  WebGpuCompareFunction,
  WebGpuCullMode,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPipelineSpec,
  WebGpuTextureFormat,
  WebGpuVertexBufferLayout,
} from "./scene-types.ts";
import { resolveGpuCompareFunc } from "./texture-formats.ts";
import { extraGpuVertexBuffers } from "./vertex-layout.ts";
import type { VertexLayoutSchema } from "./vertex-layout.ts";
import { GPU_VERTEX_STRIDE_BYTES, buildGpuColorTargets } from "./webgpu-pack.ts";

/** @hime5 effect-three.renderer.webgpu-pipe.layout-offs */
const PIPE_OFFS = { normOff: 12, uvOff: 24, instStride: 64, off32: 32, off48: 48 } as const;

export type GpuUserTextureKind = CompiledMaterialShaders["userTextures"][number]["kind"];

/** @hime5 effect-three.renderer.webgpu-pipe.req */
export interface GpuPipelineRequest {
  readonly material: MaterialDescriptor;
  readonly toneMapping: ToneMappingKind;
  readonly colorFormat: WebGpuTextureFormat;
  readonly layout: VertexLayoutSchema;
  readonly topology: DrawPrimitiveTopology;
  readonly attachments?: readonly MrtAttachmentSpec[];
  readonly sceneFogNode?: TslHookInput;
  readonly prewarm?: PrewarmController;
  readonly hasInstanceMatrix?: boolean;
  readonly hasShadowMap?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly hasDepth?: boolean;
  readonly depthFormat?: WebGpuTextureFormat;
}

/** @hime5 effect-three.renderer.webgpu-pipe.shadow-req */
export interface GpuShadowPipelineRequest {
  readonly material: MaterialDescriptor;
  readonly layout: VertexLayoutSchema;
  readonly depthFormat: WebGpuTextureFormat;
  readonly hasInstanceMatrix?: boolean;
}

/** @hime5 effect-three.renderer.webgpu-pipe.cached */
export interface CachedGpuPipeline {
  readonly pipeline: WebGpuPipelineLike;
  readonly onObjectUpdates: CompiledMaterialShaders["onObjectUpdates"];
  readonly userUniforms: CompiledMaterialShaders["userUniforms"];
  readonly userTextures: CompiledMaterialShaders["userTextures"];
  readonly hasDrawBinding: boolean;
  readonly hasShadowBinding: boolean;
  readonly hasGroup0: boolean;
  readonly hasGroup1: boolean;
}

/** @hime5 effect-three.renderer.webgpu-pipe.cached-shadow */
export interface CachedShadowPipeline {
  readonly pipeline: WebGpuPipelineLike;
  readonly userUniforms: CompiledMaterialShaders["userUniforms"];
  readonly userTextures: CompiledMaterialShaders["userTextures"];
  readonly hasGroup1: boolean;
}

/** @hime5 effect-three.renderer.webgpu-pipe.desc-input */
interface GpuPipelineDescInput {
  readonly vertModule: object;
  readonly fragModule: object;
  readonly material: MaterialDescriptor;
  readonly colorFormat: WebGpuTextureFormat;
  readonly layout: VertexLayoutSchema;
  readonly topology: DrawPrimitiveTopology;
  readonly attachments?: readonly MrtAttachmentSpec[];
  readonly hasInstanceMatrix?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly hasDepth?: boolean;
  readonly depthFormat?: WebGpuTextureFormat;
}

const gpuCullMode = (
  side: MaterialDescriptor["side"],
  topology: DrawPrimitiveTopology,
): WebGpuCullMode => {
  if (topology === "line-list" || side === "double") {
    return "none";
  }
  if (side === "back") {
    return "front";
  }
  return "back";
};

const gpuDepthCompare = (material: MaterialDescriptor): WebGpuCompareFunction => {
  if (!material.depthTest) {
    return "always";
  }
  return resolveGpuCompareFunc(material.depthFunc);
};

const buildMeshVertexBuffers = (
  layout: VertexLayoutSchema,
  hasInstanceMatrix: boolean,
): readonly WebGpuVertexBufferLayout[] => {
  const base: WebGpuVertexBufferLayout[] = [
    {
      arrayStride: GPU_VERTEX_STRIDE_BYTES,
      attributes: [
        { shaderLocation: ZERO, offset: ZERO, format: "float32x3" },
        { shaderLocation: ONE, offset: PIPE_OFFS.normOff, format: "float32x3" },
        { shaderLocation: TWO, offset: PIPE_OFFS.uvOff, format: "float32x2" },
      ],
    },
    ...extraGpuVertexBuffers(layout),
  ];
  if (hasInstanceMatrix) {
    base.push({
      arrayStride: PIPE_OFFS.instStride,
      stepMode: "instance",
      attributes: [
        { shaderLocation: TWELVE, offset: ZERO, format: "float32x4" },
        { shaderLocation: THIRTEEN, offset: SIXTEEN, format: "float32x4" },
        { shaderLocation: FOURTEEN, offset: PIPE_OFFS.off32, format: "float32x4" },
        { shaderLocation: FIFTEEN, offset: PIPE_OFFS.off48, format: "float32x4" },
      ],
    });
  }
  return base;
};

const resolvePipelineGeomState = (
  spec: GpuPipelineDescInput,
): Readonly<{
  vertexBuffers: readonly WebGpuVertexBufferLayout[];
  cullMode: WebGpuCullMode;
  depthWriteEnabled: boolean;
  depthCompare: WebGpuCompareFunction;
}> => {
  if (spec.fullscreenQuad === true) {
    return {
      vertexBuffers: [],
      cullMode: "none",
      depthWriteEnabled: false,
      depthCompare: "always",
    };
  }
  return {
    vertexBuffers: buildMeshVertexBuffers(spec.layout, spec.hasInstanceMatrix === true),
    cullMode: gpuCullMode(spec.material.side, spec.topology),
    depthWriteEnabled: spec.material.depthWrite,
    depthCompare: gpuDepthCompare(spec.material),
  };
};

const attachOptionalDepthFields = (
  base: WebGpuRenderPipelineSpec,
  spec: GpuPipelineDescInput,
): WebGpuRenderPipelineSpec => {
  let out = base;
  if (Predicate.isNotUndefined(spec.depthFormat)) {
    out = { ...out, depthFormat: spec.depthFormat };
  }
  if (spec.fullscreenQuad !== true && spec.material.polygonOffset) {
    return {
      ...out,
      depthBias: Math.trunc(spec.material.polygonOffsetUnits),
      depthBiasSlopeScale: spec.material.polygonOffsetFactor,
    };
  }
  return out;
};

const buildGpuPipelineDescriptor = (spec: GpuPipelineDescInput): WebGpuRenderPipelineSpec =>
  attachOptionalDepthFields(
    {
      vertModule: spec.vertModule,
      fragModule: spec.fragModule,
      ...resolvePipelineGeomState(spec),
      targets: buildGpuColorTargets(spec.material, spec.colorFormat, spec.attachments),
      topology: spec.topology,
      hasDepth: spec.hasDepth ?? true,
    },
    spec,
  );

const serializeMrt = (attachments?: readonly MrtAttachmentSpec[]): string => {
  if (Predicate.isUndefined(attachments) || attachments.length === ZERO) {
    return "";
  }
  const parts: string[] = [];
  for (const att of attachments) {
    parts.push(`${att.name}:${att.format}:${att.blendMode ?? "material"}`);
  }
  return EffArray.join(parts, ",");
};

export const pipelineCacheKey = (req: GpuPipelineRequest): string => {
  const { material } = req;
  return EffArray.join(
    [
      material.kind,
      req.toneMapping,
      req.colorFormat,
      material.side,
      material.blending,
      material.blendEquation,
      material.blendSrc,
      material.blendDst,
      String(material.depthTest),
      String(material.depthWrite),
      material.depthFunc,
      String(material.polygonOffset),
      String(material.polygonOffsetFactor),
      String(material.polygonOffsetUnits),
      String(material.premultipliedAlpha),
      String(material.toneMapped),
      String(material.fog),
      req.topology,
      req.layout.key,
      serializeMrt(req.attachments),
      computeMaterialHooksKey(material),
      String(req.hasInstanceMatrix === true),
      String(req.hasShadowMap === true),
      String(req.fullscreenQuad === true),
      String(req.hasDepth !== false),
      req.depthFormat ?? "",
    ],
    ":",
  );
};

export const shadowPipelineCacheKey = (req: GpuShadowPipelineRequest): string =>
  `shadow:${req.depthFormat}:${req.material.side}:${req.layout.key}:${String(req.hasInstanceMatrix === true)}:${computeMaterialHooksKey(req.material)}`;

const buildShaderSpecForGpu = (req: GpuPipelineRequest): MaterialShaderSpec => {
  let mrtCount = ONE;
  if (Predicate.isNotUndefined(req.attachments)) {
    mrtCount = req.attachments.length;
  }
  const base: MaterialShaderSpec = {
    material: req.material,
    toneMapping: req.toneMapping,
    vertexLayout: req.layout,
    mrtAttachmentCount: mrtCount,
    coordinateSystem: "webgpu",
    hasInstanceMatrix: req.hasInstanceMatrix === true,
    hasShadowMap: req.hasShadowMap === true,
    fullscreenQuad: req.fullscreenQuad === true,
  };
  if (Predicate.isNotUndefined(req.sceneFogNode)) {
    return { ...base, sceneFogNode: req.sceneFogNode };
  }
  return base;
};

const toPipelineDescInput = (
  vertModule: object,
  fragModule: object,
  req: GpuPipelineRequest,
): GpuPipelineDescInput => {
  let base: GpuPipelineDescInput = {
    vertModule,
    fragModule,
    material: req.material,
    colorFormat: req.colorFormat,
    layout: req.layout,
    topology: req.topology,
    hasInstanceMatrix: req.hasInstanceMatrix === true,
    fullscreenQuad: req.fullscreenQuad === true,
    hasDepth: req.hasDepth !== false,
  };
  if (Predicate.isNotUndefined(req.attachments)) {
    base = { ...base, attachments: req.attachments };
  }
  if (Predicate.isNotUndefined(req.depthFormat)) {
    base = { ...base, depthFormat: req.depthFormat };
  }
  return base;
};

const makeCachedPipeEntry = (
  pipeline: WebGpuPipelineLike,
  compiled: CompiledMaterialShaders,
): CachedGpuPipeline => {
  const wgsl = `${compiled.vertexWgsl}\n${compiled.fragmentWgsl}`;
  const hasUser = compiled.userUniforms.length > ZERO || compiled.userTextures.length > ZERO;
  return {
    pipeline,
    onObjectUpdates: compiled.onObjectUpdates,
    userUniforms: compiled.userUniforms,
    userTextures: compiled.userTextures,
    hasDrawBinding: EffString.includes("@group(0) @binding(0)")(wgsl),
    hasShadowBinding: EffString.includes("@group(0) @binding(5)")(wgsl),
    hasGroup0: EffString.includes("@group(0)")(wgsl),
    hasGroup1: hasUser && EffString.includes("@group(1)")(wgsl),
  };
};

const tryScheduleAsyncRenderPipe = (
  device: WebGpuDeviceLike,
  spec: Readonly<{
    key: string;
    pipeDesc: WebGpuRenderPipelineSpec;
    prewarm: Option.Option<PrewarmController>;
    onReady: (pipeline: WebGpuPipelineLike) => void;
  }>,
): boolean => {
  const compileAsync = device.createRenderPipelineAsync;
  if (
    Option.isNone(spec.prewarm) ||
    !spec.prewarm.value.isPrewarming() ||
    Predicate.isUndefined(compileAsync)
  ) {
    return false;
  }
  if (!spec.prewarm.value.isPending(spec.key)) {
    const inFlight = compileAsync(spec.pipeDesc);
    spec.prewarm.value.registerPending(
      spec.key,
      Effect.promise(() => inFlight).pipe(
        Effect.tap((pipe) =>
          Effect.sync(() => {
            spec.onReady(pipe);
          }),
        ),
        Effect.asVoid,
      ),
    );
  }
  return true;
};

export const compileMainGpuPipeline = (
  device: WebGpuDeviceLike,
  spec: Readonly<{
    key: string;
    req: GpuPipelineRequest;
    onReady: (entry: CachedGpuPipeline) => void;
  }>,
): Option.Option<CachedGpuPipeline> => {
  const compiled = compileMaterialShaders(buildShaderSpecForGpu(spec.req));
  const vertMod = device.createShaderModule({ code: compiled.vertexWgsl });
  const fragMod = device.createShaderModule({ code: compiled.fragmentWgsl });
  const pipeDesc = buildGpuPipelineDescriptor(toPipelineDescInput(vertMod, fragMod, spec.req));
  if (
    tryScheduleAsyncRenderPipe(device, {
      key: spec.key,
      pipeDesc,
      prewarm: Option.fromUndefinedOr(spec.req.prewarm),
      onReady: (pipe) => {
        spec.onReady(makeCachedPipeEntry(pipe, compiled));
      },
    })
  ) {
    return Option.none();
  }
  const entry = makeCachedPipeEntry(device.createRenderPipeline(pipeDesc), compiled);
  spec.onReady(entry);
  return Option.some(entry);
};

export const compileShadowGpuPipeline = (
  device: WebGpuDeviceLike,
  req: GpuShadowPipelineRequest,
): CachedShadowPipeline => {
  const hasInst = req.hasInstanceMatrix === true;
  const compiled = compileMaterialShaders({
    material: req.material,
    vertexLayout: req.layout,
    coordinateSystem: "webgpu",
    hasInstanceMatrix: hasInst,
  });
  const pipeline = device.createRenderPipeline({
    vertModule: device.createShaderModule({ code: compiled.shadowVertexWgsl }),
    fragModule: device.createShaderModule({ code: compiled.shadowFragmentWgsl }),
    vertexBuffers: buildMeshVertexBuffers(req.layout, hasInst),
    targets: [],
    cullMode: gpuCullMode(req.material.side, "triangle-list"),
    depthWriteEnabled: true,
    depthCompare: "less-equal",
    depthFormat: req.depthFormat,
  });
  const wgsl = `${compiled.shadowVertexWgsl}\n${compiled.shadowFragmentWgsl}`;
  const hasUser = compiled.userUniforms.length > ZERO || compiled.userTextures.length > ZERO;
  return {
    pipeline,
    userUniforms: compiled.userUniforms,
    userTextures: compiled.userTextures,
    hasGroup1: hasUser && EffString.includes("@group(1)")(wgsl),
  };
};

export const samplerCacheKey = (desc: TextureDescriptor): string =>
  `${desc.wrapS}:${desc.wrapT}:${desc.wrapR}:${desc.minFilter}:${desc.magFilter}:${String(desc.anisotropy)}:${desc.format}:${Option.getOrElse(desc.compareFunction, () => "none")}`;

/** @hime5 effect-three.renderer.webgpu-pipe.builtin-sampler-kind */
export type BuiltinGpuSamplerKind = "default" | "shadow" | "nearest";

export const createBuiltinGpuSampler = (
  device: WebGpuDeviceLike,
  kind: BuiltinGpuSamplerKind,
): object => {
  if (kind === "shadow") {
    return device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
      compare: "less-equal",
    });
  }
  if (kind === "nearest") {
    return device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "nearest",
      minFilter: "nearest",
      mipmapFilter: "nearest",
    });
  }
  return device.createSampler({
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  });
};

export const hookDisposeOnce = (
  hooked: Readonly<{ has: (obj: object) => boolean; add: (obj: object) => unknown }>,
  target: object & Readonly<{ dispose: () => void }>,
  onDispose: () => void,
): void => {
  if (hooked.has(target) || !Object.isExtensible(target)) {
    return;
  }
  hooked.add(target);
  const prev = target.dispose.bind(target);
  Object.defineProperty(target, "dispose", {
    configurable: true,
    writable: true,
    value: (): void => {
      prev();
      onDispose();
    },
  });
};

export const finishTexHandleUpdate = (handle: TextureHandleLike): void => {
  if (handle.kind === "array") {
    handle.clearLayerUpdates();
    handle.triggerUpdate();
    return;
  }
  handle.needsUpdate = false;
};

export const destroyAll = (items: Iterable<Readonly<{ destroy: () => void }>>): void => {
  for (const item of items) {
    item.destroy();
  }
};
