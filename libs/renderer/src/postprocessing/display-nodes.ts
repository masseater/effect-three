import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { tslTexture, tslUniform, tslVec4 } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate } from "effect";

import type {
  CameraInput,
  NodeMaterialHandle,
  RenderTargetHandle,
  RendererHostLike,
  TextureColorSpace,
  TextureFormat,
  ToneMappingKind,
} from "#/types.ts";

import {
  buildBloomTslExpr,
  compileBloomDisplayGlsl,
  compileBloomDisplayWgsl,
  compileFxaaDisplayGlsl,
  compileFxaaDisplayWgsl,
  compileGtaoGlsl,
  compileGtaoWgsl,
  compileRenderOutputGlsl,
  compileRenderOutputWgsl,
  createRenderOutputMatCache,
  resolveVec4TslExpr,
} from "./display-shaders.ts";
import {
  buildFxaaTslExpr,
  buildGtaoTslExpr,
  createPassRenderTarget,
  createQuadMat,
  registerAstOwner,
  registerOwnedTex,
  runOffscreenQuadStep,
  unregisterTexNameOwner,
} from "./pass-target.ts";

type TslVec4Expr = ReturnType<typeof tslVec4>;
type TslTexHandle = ReturnType<typeof tslTexture>;
type TslFloatUniform = ReturnType<typeof tslUniform<number>>;
/** @hime5 effect-three.post.display-nodes.gtao-ref-key */
type GtaoRefKey = "radius" | "thickness" | "distanceExponent" | "scale" | "samples";

/** @hime5 effect-three.post.display-nodes.counter */
const DISPLAY_COUNTER = { id: ZERO };

/** @hime5 effect-three.post.display-nodes.defaults */
const DISPLAY_DEFAULTS = {
  bloomStrength: 0.14,
  bloomRadius: 0.34,
  bloomThreshold: 1.35,
  bloomMipLevels: 5,
  gtaoRadius: 3.2,
  gtaoThickness: 2,
  gtaoDistExp: 1.4,
  gtaoScale: 1.25,
  gtaoSamples: 8,
  gtaoTemporal: 0.1,
  fxaaInitStep: 0.001,
} as const;

/** @hime5 effect-three.post.display-nodes.node-update-mode */
export type NodeUpdateMode = "none" | "frame" | "render" | "object";

/** @hime5 effect-three.post.display-nodes.frame-context */
export interface NodeFrameContext {
  readonly renderer: RendererHostLike;
  readonly frameId?: number;
}

/** @hime5 effect-three.post.display-nodes.scalar-ref */
export interface MutableScalarRef {
  value: number;
}

/** @hime5 effect-three.post.display-nodes.bloom-options */
export interface BloomNodeOptions {
  readonly strength?: number;
  readonly radius?: number;
  readonly threshold?: number;
  readonly mipLevels?: number;
}

/** @hime5 effect-three.post.display-nodes.quad-base-node */
interface QuadGraphNodeBase extends TslVec4Expr {
  readonly renderTarget: RenderTargetHandle;
  readonly disposed: boolean;
  readonly getTextureNode: () => TslTexHandle;
  readonly compileWgsl: () => string;
  readonly compileGlsl: () => string;
  readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<void>;
  readonly dispose: () => void;
}

/** @hime5 effect-three.post.display-nodes.render-output-node */
export interface RenderOutputGraphNode extends QuadGraphNodeBase {
  readonly kind: "render-output";
  readonly source: unknown;
  toneMapping: ToneMappingKind;
  outputColorSpace: TextureColorSpace;
}

/** @hime5 effect-three.post.display-nodes.bloom-node */
export interface BloomGraphNode extends QuadGraphNodeBase {
  readonly kind: "bloom";
  readonly source: unknown;
  strength: number;
  radius: number;
  threshold: number;
  mipLevels: number;
}

/** @hime5 effect-three.post.display-nodes.gtao-node */
export interface GtaoGraphNode extends QuadGraphNodeBase {
  readonly kind: "gtao";
  readonly depthNode: unknown;
  readonly normalNode: unknown;
  readonly camera: CameraInput;
  resolutionScale: number;
  readonly radius: MutableScalarRef;
  readonly thickness: MutableScalarRef;
  readonly distanceExponent: MutableScalarRef;
  readonly scale: MutableScalarRef;
  readonly samples: MutableScalarRef;
  useTemporalFiltering: boolean;
}

/** @hime5 effect-three.post.display-nodes.fxaa-node */
export interface FxaaGraphNode extends QuadGraphNodeBase {
  readonly kind: "fxaa";
  readonly source: unknown;
}

/** @hime5 effect-three.post.display-nodes.custom-spec */
export interface CustomNodeSpec {
  readonly id?: string;
  readonly updateBeforeType?: NodeUpdateMode;
  readonly updateBefore?: (frame: NodeFrameContext) => Effect.Effect<void> | void;
  readonly setup?: () => TslVec4Expr;
  readonly dispose?: () => void;
}

/** @hime5 effect-three.post.display-nodes.custom-node */
export interface CustomGraphNode extends TslVec4Expr {
  readonly id: string;
  readonly kind: "custom";
  updateBeforeType: NodeUpdateMode;
  readonly lastUpdatedFrame: number;
  readonly disposed: boolean;
  readonly setup: () => TslVec4Expr;
  readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<void>;
  readonly dispose: () => void;
}

type QuadLifePart = Pick<
  QuadGraphNodeBase,
  "renderTarget" | "disposed" | "getTextureNode" | "updateBefore" | "dispose"
>;

const createQuadTargetAndTex = (
  prefix: string,
  format: TextureFormat,
): Readonly<{ id: string; rt: RenderTargetHandle; texNode: TslTexHandle }> => {
  DISPLAY_COUNTER.id += ONE;
  const id = `${prefix}-${String(DISPLAY_COUNTER.id)}`;
  const rt = createPassRenderTarget(`${id}-rt`, {
    width: ONE,
    height: ONE,
    format,
    samples: ONE,
    hasDepth: false,
  });
  return { id, rt, texNode: tslTexture(rt.texture) };
};

const makeQuadLifecycle = (
  rt: RenderTargetHandle,
  texNode: TslTexHandle,
  hooks: Readonly<{
    getScale: () => number;
    prepare: (dims: Readonly<{ width: number; height: number }>) => NodeMaterialHandle;
    onDispose: () => void;
  }>,
): QuadLifePart => {
  let disposed = false;
  return {
    renderTarget: rt,
    get disposed(): boolean {
      return disposed;
    },
    getTextureNode: (): TslTexHandle => texNode,
    updateBefore: (frame: NodeFrameContext): Effect.Effect<void> =>
      Effect.suspend(() => {
        if (disposed) {
          return Effect.void;
        }
        return runOffscreenQuadStep(frame.renderer, {
          rt,
          texNode,
          scale: Math.max(Number.EPSILON, hooks.getScale()),
          prepare: hooks.prepare,
        });
      }),
    dispose: (): void => {
      if (!disposed) {
        disposed = true;
        rt.dispose();
        hooks.onDispose();
        unregisterTexNameOwner(texNode.textureName);
      }
    },
  };
};

export const tslRenderOutput = (
  color: unknown,
  toneMapping: ToneMappingKind = "neutral",
  outputColorSpace: TextureColorSpace = "srgb",
): RenderOutputGraphNode => {
  const { id, rt, texNode } = createQuadTargetAndTex("render-output", "rgba8unorm");
  const selfRef: { current: Option.Option<RenderOutputGraphNode> } = { current: Option.none() };
  const matCache = createRenderOutputMatCache(id, color, {
    toneMapping,
    colorSpace: outputColorSpace,
  });
  const cur = (): Readonly<{ toneMapping: ToneMappingKind; outputColorSpace: TextureColorSpace }> =>
    Option.getOrElse(selfRef.current, () => ({ toneMapping, outputColorSpace }));
  const node: RenderOutputGraphNode = {
    ...resolveVec4TslExpr(texNode),
    ...makeQuadLifecycle(rt, texNode, {
      getScale: () => ONE,
      prepare: () => matCache.resolve(cur().toneMapping, cur().outputColorSpace),
      onDispose: matCache.disposeCurrent,
    }),
    kind: "render-output",
    source: color,
    toneMapping,
    outputColorSpace,
    compileWgsl: (): string => compileRenderOutputWgsl(cur().toneMapping, cur().outputColorSpace),
    compileGlsl: (): string => compileRenderOutputGlsl(cur().toneMapping, cur().outputColorSpace),
  };
  selfRef.current = Option.some(node);
  registerOwnedTex(texNode, node);
  return node;
};

const parseBloomObject = (opts: BloomNodeOptions): Required<BloomNodeOptions> => ({
  strength: opts.strength ?? DISPLAY_DEFAULTS.bloomStrength,
  radius: opts.radius ?? DISPLAY_DEFAULTS.bloomRadius,
  threshold: opts.threshold ?? DISPLAY_DEFAULTS.bloomThreshold,
  mipLevels: Math.max(ONE, Math.trunc(opts.mipLevels ?? DISPLAY_DEFAULTS.bloomMipLevels)),
});

const parseBloomArgs = (
  args: readonly [number | BloomNodeOptions | undefined, number | undefined, number | undefined],
): Required<BloomNodeOptions> => {
  const first = args[ZERO];
  if (Predicate.isNotUndefined(first) && !Predicate.isNumber(first)) {
    return parseBloomObject(first);
  }
  return {
    strength: first ?? DISPLAY_DEFAULTS.bloomStrength,
    radius: args[ONE] ?? DISPLAY_DEFAULTS.bloomRadius,
    threshold: args[TWO] ?? DISPLAY_DEFAULTS.bloomThreshold,
    mipLevels: DISPLAY_DEFAULTS.bloomMipLevels,
  };
};

const makeBloomUniforms = (
  opts: Required<BloomNodeOptions>,
): Readonly<{
  uStrength: TslFloatUniform;
  uRadius: TslFloatUniform;
  uThreshold: TslFloatUniform;
}> => ({
  uStrength: tslUniform(opts.strength, "float", "uStrength"),
  uRadius: tslUniform(opts.radius, "float", "uRadius"),
  uThreshold: tslUniform(opts.threshold, "float", "uThreshold"),
});

export const tslBloom = (
  input: unknown,
  ...args: readonly [
    strengthOrOptions?: number | BloomNodeOptions,
    radius?: number,
    threshold?: number,
  ]
): BloomGraphNode => {
  const opts = parseBloomArgs([args[ZERO], args[ONE], args[TWO]]);
  const { id, rt, texNode } = createQuadTargetAndTex("bloom", "rgba16float");
  const selfRef: { current: Option.Option<BloomGraphNode> } = { current: Option.none() };
  const uniforms = makeBloomUniforms(opts);
  const quadMat = createQuadMat(`${id}-quad`, buildBloomTslExpr(input, uniforms));
  const cur = (): Required<BloomNodeOptions> => Option.getOrElse(selfRef.current, () => opts);
  const node: BloomGraphNode = {
    ...resolveVec4TslExpr(texNode),
    ...makeQuadLifecycle(rt, texNode, {
      getScale: () => ONE,
      prepare: (): NodeMaterialHandle => {
        const params = cur();
        uniforms.uStrength.value = params.strength;
        uniforms.uRadius.value = params.radius;
        uniforms.uThreshold.value = params.threshold;
        return quadMat;
      },
      onDispose: () => {
        quadMat.dispose();
      },
    }),
    kind: "bloom",
    source: input,
    ...opts,
    compileWgsl: (): string => compileBloomDisplayWgsl(cur()),
    compileGlsl: (): string => compileBloomDisplayGlsl(cur()),
  };
  selfRef.current = Option.some(node);
  registerOwnedTex(texNode, node);
  return node;
};

const makeGtaoRefs = (): Readonly<Record<GtaoRefKey, MutableScalarRef>> => ({
  radius: { value: DISPLAY_DEFAULTS.gtaoRadius },
  thickness: { value: DISPLAY_DEFAULTS.gtaoThickness },
  distanceExponent: { value: DISPLAY_DEFAULTS.gtaoDistExp },
  scale: { value: DISPLAY_DEFAULTS.gtaoScale },
  samples: { value: DISPLAY_DEFAULTS.gtaoSamples },
});

const snapGtaoParams = (
  refs: Readonly<Record<GtaoRefKey, Readonly<MutableScalarRef>>>,
  temporalOn: boolean,
): Parameters<typeof compileGtaoWgsl>[0] => {
  let temporalBlend = ZERO;
  if (temporalOn) {
    temporalBlend = DISPLAY_DEFAULTS.gtaoTemporal;
  }
  return {
    radius: refs.radius.value,
    thickness: refs.thickness.value,
    distanceExponent: refs.distanceExponent.value,
    scale: refs.scale.value,
    samples: refs.samples.value,
    temporalBlend,
  };
};

const makeGtaoUniforms = (
  refs: Readonly<Record<GtaoRefKey, Readonly<MutableScalarRef>>>,
): Readonly<{
  uRadius: TslFloatUniform;
  uThickness: TslFloatUniform;
  uDistExp: TslFloatUniform;
  uScale: TslFloatUniform;
}> => ({
  uRadius: tslUniform(refs.radius.value, "float", "uRadius"),
  uThickness: tslUniform(refs.thickness.value, "float", "uThickness"),
  uDistExp: tslUniform(refs.distanceExponent.value, "float", "uDistExp"),
  uScale: tslUniform(refs.scale.value, "float", "uScale"),
});

export const tslGtao = (
  depthNode: unknown,
  normalNode: unknown,
  camera: CameraInput,
): GtaoGraphNode => {
  const { id, rt, texNode } = createQuadTargetAndTex("gtao", "rgba8unorm");
  const refs = makeGtaoRefs();
  const selfRef: { current: Option.Option<GtaoGraphNode> } = { current: Option.none() };
  const uniforms = makeGtaoUniforms(refs);
  const quadMat = createQuadMat(`${id}-quad`, buildGtaoTslExpr(depthNode, normalNode, uniforms));
  const isTemporal = (): boolean => Option.exists(selfRef.current, (it) => it.useTemporalFiltering);
  const node: GtaoGraphNode = {
    ...resolveVec4TslExpr(texNode),
    ...makeQuadLifecycle(rt, texNode, {
      getScale: () =>
        Option.match(selfRef.current, { onNone: () => ONE, onSome: (it) => it.resolutionScale }),
      prepare: (): NodeMaterialHandle => {
        uniforms.uRadius.value = refs.radius.value;
        uniforms.uThickness.value = refs.thickness.value;
        uniforms.uDistExp.value = refs.distanceExponent.value;
        uniforms.uScale.value = refs.scale.value;
        return quadMat;
      },
      onDispose: () => {
        quadMat.dispose();
      },
    }),
    kind: "gtao",
    depthNode,
    normalNode,
    camera,
    resolutionScale: ONE,
    useTemporalFiltering: false,
    ...refs,
    compileWgsl: (): string => compileGtaoWgsl(snapGtaoParams(refs, isTemporal())),
    compileGlsl: (): string => compileGtaoGlsl(snapGtaoParams(refs, isTemporal())),
  };
  selfRef.current = Option.some(node);
  registerOwnedTex(texNode, node);
  return node;
};

export const tslFxaa = (textureNode: unknown): FxaaGraphNode => {
  const { id, rt, texNode } = createQuadTargetAndTex("fxaa", "rgba8unorm");
  const uTexelStep = tslUniform<readonly [number, number]>(
    [DISPLAY_DEFAULTS.fxaaInitStep, DISPLAY_DEFAULTS.fxaaInitStep],
    "vec2",
    "uTexelStep",
  );
  const quadMat = createQuadMat(`${id}-quad`, buildFxaaTslExpr(textureNode, uTexelStep));
  const node: FxaaGraphNode = {
    ...resolveVec4TslExpr(texNode),
    ...makeQuadLifecycle(rt, texNode, {
      getScale: () => ONE,
      prepare: (dims): NodeMaterialHandle => {
        uTexelStep.value = [ONE / Math.max(ONE, dims.width), ONE / Math.max(ONE, dims.height)];
        return quadMat;
      },
      onDispose: () => {
        quadMat.dispose();
      },
    }),
    kind: "fxaa",
    source: textureNode,
    compileWgsl: (): string => compileFxaaDisplayWgsl(),
    compileGlsl: (): string => compileFxaaDisplayGlsl(),
  };
  registerOwnedTex(texNode, node);
  return node;
};

const invokeCustomHook = (
  hookFn: CustomNodeSpec["updateBefore"],
  frame: NodeFrameContext,
): Effect.Effect<void> => {
  if (Predicate.isUndefined(hookFn)) {
    return Effect.void;
  }
  const res = hookFn(frame);
  if (Effect.isEffect(res)) {
    return res;
  }
  return Effect.void;
};

export const createCustomNode = (spec: CustomNodeSpec = {}): CustomGraphNode => {
  const setupFn = spec.setup ?? ((): TslVec4Expr => tslVec4(ONE, ONE, ONE, ONE));
  const base = resolveVec4TslExpr(setupFn());
  const selfRef: { current: Option.Option<CustomGraphNode> } = { current: Option.none() };
  let lastUpdatedFrame = -ONE;
  let disposed = false;
  const node: CustomGraphNode = {
    ...base,
    id: spec.id ?? "custom-node",
    kind: "custom",
    updateBeforeType: spec.updateBeforeType ?? "frame",
    get lastUpdatedFrame(): number {
      return lastUpdatedFrame;
    },
    get disposed(): boolean {
      return disposed;
    },
    setup: setupFn,
    updateBefore: (frame: NodeFrameContext): Effect.Effect<void> =>
      Effect.suspend(() => {
        const mode = Option.match(selfRef.current, {
          onNone: () => spec.updateBeforeType ?? "frame",
          onSome: (it) => it.updateBeforeType,
        });
        const frameId = frame.frameId ?? ZERO;
        if (disposed || mode === "none" || (mode === "frame" && frameId === lastUpdatedFrame)) {
          return Effect.void;
        }
        lastUpdatedFrame = frameId;
        return invokeCustomHook(spec.updateBefore, frame);
      }),
    dispose: (): void => {
      if (!disposed) {
        disposed = true;
        Option.map(Option.fromUndefinedOr(spec.dispose), (fn) => {
          fn();
        });
      }
    },
  };
  selfRef.current = Option.some(node);
  registerAstOwner(base.ast, node);
  return node;
};
