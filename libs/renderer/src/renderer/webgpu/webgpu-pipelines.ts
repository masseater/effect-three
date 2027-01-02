import { NO_ITEMS, WHOLE } from "@effect-three/numbers";
import {
  Array as EffArray,
  Effect,
  Option,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

import type { DrawPrimitiveTopology, TslHookInput } from "#/renderer/contract.ts";
import { shadingVariantKey } from "#/renderer/lighting/index.ts";
import {
  compileMaterialShaders,
  computeMaterialHooksKey,
  outputPlanKey,
  toneKey,
} from "#/renderer/material-program/index.ts";
import type {
  CompiledMaterialShaders,
  MaterialShaderSpec,
} from "#/renderer/material-program/index.ts";
import type { PrewarmController } from "#/renderer/prewarm.ts";
import type {
  VertexLayoutSchema,
  WebGpuCullMode,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPipelineSpec,
  WebGpuTextureFormat,
  WebGpuVertexBufferLayout,
} from "#/renderer/scene-input/index.ts";
import { extraGpuVertexBuffers } from "#/renderer/scene-input/index.ts";
import { serializeCustomLightNodesKey, serializeLightLayout } from "#/renderer/shadow/index.ts";
import type { CustomLightNodeEntry } from "#/renderer/shadow/index.ts";

import { GPU_VERTEX_STRIDE_BYTES, buildGpuColorTargets } from "./webgpu-pack.ts";
import { gpuStencilState } from "./webgpu-stencil.ts";
import type {
  DepthFuncMode,
  MaterialDescriptor,
  MrtAttachmentSpec,
  ToneMappingKind,
} from "./webgpu-stencil.ts";

export type { BufferGeometry } from "#/renderer/contract.ts";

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
  readonly outputs?: MaterialShaderSpec["outputs"];
  readonly sceneFogNode?: TslHookInput;
  readonly lightLayout?: MaterialShaderSpec["lightLayout"];
  readonly lightShadowNodes?: readonly CustomLightNodeEntry[];
  readonly customLightNodes?: readonly CustomLightNodeEntry[];
  readonly prewarm?: PrewarmController;
  readonly hasInstanceMatrix?: boolean;
  readonly isMirrored?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly hasDepth?: boolean;
  readonly depthFormat?: WebGpuTextureFormat;
  readonly samples?: number;
}

/** @hime5 effect-three.renderer.webgpu-pipe.shadow-req */
export interface GpuShadowPipelineRequest {
  readonly material: MaterialDescriptor;
  readonly layout: VertexLayoutSchema;
  readonly depthFormat: WebGpuTextureFormat;
  readonly topology: DrawPrimitiveTopology;
  readonly hasInstanceMatrix?: boolean;
  readonly isMirrored?: boolean;
}

/** @hime5 effect-three.renderer.webgpu-pipe.cached */
export interface CachedGpuPipeline {
  readonly pipeline: WebGpuPipelineLike;
  readonly onObjectUpdates: CompiledMaterialShaders["onObjectUpdates"];
  readonly userUniforms: CompiledMaterialShaders["userUniforms"];
  readonly userTextures: CompiledMaterialShaders["userTextures"];
  readonly hasDrawBinding: boolean;
  readonly hasDfgBinding: boolean;
  readonly hasEnvironmentBinding: boolean;
  readonly hasAreaBinding: boolean;
  readonly hasGroup0: boolean;
  readonly hasGroup1: boolean;
}

/** @hime5 effect-three.renderer.webgpu-pipe.cached-shadow */
export interface CachedShadowPipeline {
  readonly pipeline: WebGpuPipelineLike;
  readonly onObjectUpdates: CompiledMaterialShaders["onObjectUpdates"];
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
  readonly isMirrored?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly hasDepth?: boolean;
  readonly depthFormat?: WebGpuTextureFormat;
  readonly samples?: number;
}

const gpuCullMode = (
  side: MaterialDescriptor["side"],
  topology: DrawPrimitiveTopology,
): WebGpuCullMode => {
  if (topology !== "triangle-list" || side === "double") {
    return "none";
  }
  if (side === "back") {
    return "front";
  }
  return "back";
};

const gpuDepthCompare = (material: MaterialDescriptor): DepthFuncMode => {
  if (!material.depthTest) {
    return "always";
  }
  return material.depthFunc;
};

const buildMeshVertexBuffers = (
  layout: VertexLayoutSchema,
  hasInstanceMatrix: boolean,
): readonly WebGpuVertexBufferLayout[] => {
  const base: WebGpuVertexBufferLayout[] = [
    {
      arrayStride: GPU_VERTEX_STRIDE_BYTES,
      attributes: [
        { shaderLocation: 0, offset: 0, format: "float32x3" },
        { shaderLocation: 1, offset: PIPE_OFFS.normOff, format: "float32x3" },
        { shaderLocation: 2, offset: PIPE_OFFS.uvOff, format: "float32x2" },
      ],
    },
    ...extraGpuVertexBuffers(layout),
  ];
  if (hasInstanceMatrix) {
    base.push({
      arrayStride: PIPE_OFFS.instStride,
      stepMode: "instance",
      attributes: [
        { shaderLocation: 12, offset: 0, format: "float32x4" },
        { shaderLocation: 13, offset: 16, format: "float32x4" },
        { shaderLocation: 14, offset: PIPE_OFFS.off32, format: "float32x4" },
        { shaderLocation: 15, offset: PIPE_OFFS.off48, format: "float32x4" },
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
  depthCompare: DepthFuncMode;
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

const isFilled = ({ fullscreenQuad, topology }: GpuPipelineDescInput): boolean =>
  fullscreenQuad !== true && topology === "triangle-list";

const attachOptionalDepthFields = (
  base: WebGpuRenderPipelineSpec,
  spec: GpuPipelineDescInput,
): WebGpuRenderPipelineSpec => {
  let out = base;
  if (Predicate.isNotUndefined(spec.depthFormat)) {
    out = { ...out, depthFormat: spec.depthFormat };
  }
  const stencil = gpuStencilState(spec.material, spec.depthFormat);
  if (Option.isSome(stencil)) {
    out = { ...out, stencil: stencil.value };
  }
  if (isFilled(spec) && spec.material.polygonOffset) {
    return {
      ...out,
      depthBias: Math.trunc(spec.material.polygonOffsetUnits),
      depthBiasSlopeScale: spec.material.polygonOffsetFactor,
    };
  }
  return out;
};

const coverageOf = ({
  material,
  samples = WHOLE,
}: GpuPipelineDescInput): Pick<WebGpuRenderPipelineSpec, "alphaToCoverage" | "samples"> => ({
  samples,
  alphaToCoverage: material.alphaToCoverage && samples > WHOLE,
});

const buildGpuPipelineDescriptor = (spec: GpuPipelineDescInput): WebGpuRenderPipelineSpec =>
  attachOptionalDepthFields(
    {
      vertModule: spec.vertModule,
      fragModule: spec.fragModule,
      ...resolvePipelineGeomState(spec),
      targets: buildGpuColorTargets(spec.material, spec.colorFormat, spec.attachments),
      topology: spec.topology,
      isMirrored: spec.isMirrored === true,
      hasDepth: spec.hasDepth ?? true,
      ...coverageOf(spec),
    },
    spec,
  );

const blendKey = ({ blendMode = "material" }: MrtAttachmentSpec): string => {
  if (Predicate.isString(blendMode)) {
    return blendMode;
  }
  return EffArray.join(EffArray.map(EffRecord.values(blendMode), String), "-");
};

const serializeMrt = (attachments?: readonly MrtAttachmentSpec[]): string => {
  if (Predicate.isUndefined(attachments) || attachments.length === NO_ITEMS) {
    return "";
  }
  const parts: string[] = [];
  for (const att of attachments) {
    parts.push(`${att.name}:${att.format}:${blendKey(att)}`);
  }
  return EffArray.join(parts, ",");
};

const rasterKey = (material: MaterialDescriptor): string =>
  EffArray.join(
    [
      String(material.colorWrite),
      String(material.stencilWrite),
      material.stencilFunc,
      String(material.stencilFuncMask),
      String(material.stencilWriteMask),
      material.stencilFail,
      material.stencilZFail,
      material.stencilZPass,
    ],
    ",",
  );

export const pipelineCacheKey = (req: GpuPipelineRequest): string => {
  const { material } = req;
  return EffArray.join(
    [
      shadingVariantKey(material),
      toneKey(req.toneMapping),
      req.colorFormat,
      material.side,
      material.blending,
      material.blendEquation,
      material.blendSrc,
      material.blendDst,
      material.blendEquationAlpha,
      material.blendSrcAlpha,
      material.blendDstAlpha,
      rasterKey(material),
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
      outputPlanKey(req.outputs),
      computeMaterialHooksKey(material, req.sceneFogNode),
      serializeLightLayout(req.lightLayout),
      serializeCustomLightNodesKey(req.lightShadowNodes),
      serializeCustomLightNodesKey(req.customLightNodes),
      String(req.hasInstanceMatrix === true),
      String(req.isMirrored === true),
      String(req.fullscreenQuad === true),
      String(req.hasDepth !== false),
      req.depthFormat ?? "",
      String(req.samples ?? WHOLE),
      String(material.alphaToCoverage),
    ],
    ":",
  );
};

export const shadowPipelineCacheKey = (req: GpuShadowPipelineRequest): string =>
  `shadow:${req.topology}:${req.depthFormat}:${req.material.side}:${req.layout.key}:${String(req.hasInstanceMatrix === true)}:${String(req.isMirrored === true)}:${computeMaterialHooksKey(req.material)}`;

const attachOptionalShaderHooks = (
  initial: MaterialShaderSpec,
  req: GpuPipelineRequest,
): MaterialShaderSpec => {
  let out = initial;
  if (Predicate.isNotUndefined(req.sceneFogNode)) {
    out = { ...out, sceneFogNode: req.sceneFogNode };
  }
  if (Predicate.isNotUndefined(req.lightLayout)) {
    out = { ...out, lightLayout: req.lightLayout };
  }
  if (Predicate.isNotUndefined(req.lightShadowNodes)) {
    out = { ...out, lightShadowNodes: req.lightShadowNodes };
  }
  if (Predicate.isNotUndefined(req.customLightNodes) && req.customLightNodes.length > NO_ITEMS) {
    out = { ...out, customLightNodes: req.customLightNodes };
  }
  return out;
};

const buildShaderSpecForGpu = (req: GpuPipelineRequest): MaterialShaderSpec =>
  attachOptionalShaderHooks(
    {
      material: req.material,
      toneMapping: req.toneMapping,
      vertexLayout: req.layout,
      outputs: req.outputs,
      coordinateSystem: "webgpu",
      hasInstanceMatrix: req.hasInstanceMatrix === true,
      fullscreenQuad: req.fullscreenQuad === true,
    },
    req,
  );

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
    isMirrored: req.isMirrored === true,
    fullscreenQuad: req.fullscreenQuad === true,
    hasDepth: req.hasDepth !== false,
    samples: req.samples ?? WHOLE,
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
  const hasUser =
    compiled.userUniforms.length > NO_ITEMS || compiled.userTextures.length > NO_ITEMS;
  return {
    pipeline,
    onObjectUpdates: compiled.onObjectUpdates,
    userUniforms: compiled.userUniforms,
    userTextures: compiled.userTextures,
    hasDrawBinding: EffString.includes("@group(0) @binding(0)")(wgsl),
    hasDfgBinding: EffString.includes("@group(0) @binding(7)")(wgsl),
    hasEnvironmentBinding: EffString.includes("@group(0) @binding(9)")(wgsl),
    hasAreaBinding: EffString.includes("@group(0) @binding(11)")(wgsl),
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
    topology: req.topology,
    cullMode: gpuCullMode(req.material.side, req.topology),
    isMirrored: req.isMirrored === true,
    depthWriteEnabled: true,
    depthCompare: "less-equal",
    depthFormat: req.depthFormat,
  });
  const wgsl = `${compiled.shadowVertexWgsl}\n${compiled.shadowFragmentWgsl}`;
  const hasUser =
    compiled.userUniforms.length > NO_ITEMS || compiled.userTextures.length > NO_ITEMS;
  return {
    pipeline,
    onObjectUpdates: compiled.onObjectUpdates,
    userUniforms: compiled.userUniforms,
    userTextures: compiled.userTextures,
    hasGroup1: hasUser && EffString.includes("@group(1)")(wgsl),
  };
};
