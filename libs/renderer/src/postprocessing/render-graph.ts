import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { texture2D } from "@effect-three/shading/textures";
import { freshName, tslFloat, tslTexture } from "@effect-three/tsl/tsl";
import type { tslVec4 } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate, Record as EffRecord } from "effect";

import type {
  CameraInput,
  DirectionalShadowCasterHandle,
  LightInput,
  MaterialInput,
  MrtAttachmentBlendMode,
  NodeMaterialHandle,
  RenderStats,
  RenderTargetHandle,
  RendererHostLike,
  RgbColor,
  SceneGraphInput,
  TextureDescriptor,
  TextureFormat,
  TextureInput,
  ToneMappingKind,
  ViewportRect,
} from "#/types.ts";

import {
  collectGraphUpdaters,
  createPassRenderTarget,
  createQuadMat,
  registerAstOwner,
} from "./pass-target.ts";
import type { NodeFrameContext } from "./pass-target.ts";
import { tslRenderOutput } from "./render-output.ts";
import { compilePassSceneMaterials } from "./scene-materials.ts";
import { resolveVec4TslExpr } from "./texture-input.ts";

type TslTexHandle = ReturnType<typeof tslTexture>;

type TslFloatExpr = ReturnType<typeof tslFloat>;

type TslVec4Expr = ReturnType<typeof tslVec4>;

/** @hime5 effect-three.post.render-graph.node-updater-fn */
type NodeUpdaterFn = (frame: NodeFrameContext) => Effect.Effect<unknown>;

type RenderSceneArg = Parameters<RendererHostLike["renderScene"]>[0];

/** @hime5 effect-three.post.render-graph.min-viewz-denom */
const MIN_VIEWZ_DENOM = 0.0001;

/** @hime5 effect-three.post.render-graph.pass-options */
export interface TslPassOptions {
  readonly id?: string;
  readonly samples?: number;
  readonly resolutionScale?: number;
  readonly width?: number;
  readonly height?: number;
  readonly format?: TextureFormat;
  readonly materials?: Readonly<Record<string, MaterialInput>>;
  readonly lights?: readonly LightInput[];
  readonly shadowCasters?: readonly DirectionalShadowCasterHandle[];
  readonly textures?: Readonly<Record<string, TextureInput>>;
  readonly clearColor?: RgbColor;
  readonly clearAlpha?: number;
}

/** @hime5 effect-three.post.render-graph.pass-mrt-input */
export interface PassMrtInput {
  readonly attachments: Readonly<Record<string, unknown>>;
  readonly blendModes?: Readonly<Record<string, unknown>>;
}

/** @hime5 effect-three.post.render-graph.pass-node */
export interface PassGraphNode extends TslVec4Expr {
  readonly id: string;
  readonly kind: "scene-pass";
  readonly scene: SceneGraphInput;
  readonly camera: CameraInput;
  readonly renderTarget: RenderTargetHandle;
  readonly disposed: boolean;
  readonly setMRT: (mrt: PassMrtInput) => PassGraphNode;
  readonly getTexture: (name?: string) => Option.Option<TextureDescriptor>;
  readonly getTextureNode: (name?: string) => TslTexHandle;
  readonly getViewZNode: () => TslFloatExpr;
  readonly setResolutionScale: (scale: number) => PassGraphNode;
  readonly getResolutionScale: () => number;
  readonly setViewport: (rect: ViewportRect | null) => PassGraphNode;
  readonly getViewport: () => Option.Option<ViewportRect>;
  readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<RenderStats>;
  readonly compileAsync: (renderer: RendererHostLike) => Effect.Effect<number>;
  readonly dispose: () => void;
}

/** @hime5 effect-three.post.render-graph.pipeline-options */
export interface RenderPipelineOptions {
  readonly outputColorTransform?: boolean;
  readonly dependencies?: readonly Readonly<{
    readonly updateBefore: (frame: NodeFrameContext) => Effect.Effect<unknown>;
  }>[];
}

/** @hime5 effect-three.post.render-graph.pipeline-handle */
export interface RenderPipelineHandle {
  outputNode: unknown;
  outputColorTransform: boolean;
  readonly disposed: boolean;
  readonly render: Effect.Effect<RenderStats>;
  readonly dispose: () => void;
}

const resolveBlendMode = (name: string, raw: unknown): MrtAttachmentBlendMode => {
  if (raw === "none" || raw === "normal" || raw === "material") {
    return raw;
  }
  if (name === "output") {
    return "material";
  }
  return "none";
};

const applyMrtToTarget = (rt: RenderTargetHandle, mrt: PassMrtInput): void => {
  const blends = mrt.blendModes ?? {};
  for (const name of EffRecord.keys(mrt.attachments)) {
    const mode = resolveBlendMode(name, blends[name]);
    if (name === "output") {
      rt.setAttachmentBlendMode("output", mode);
    } else if (name === "normal") {
      rt.addAttachment({ name, format: "rgba8unorm", filter: "nearest", blendMode: mode });
    } else {
      rt.addAttachment({ name, format: rt.format, filter: "linear", blendMode: mode });
    }
  }
};

const emptyStats = (frame: NodeFrameContext): RenderStats => ({
  frame: frame.frameId ?? NOTHING,
  drawCalls: 0,
  triangles: 0,
  instances: 0,
  backend: frame.renderer.backend,
});

const resolvePassAttachmentTex = (rt: RenderTargetHandle, name: string): TextureDescriptor =>
  Option.getOrElse(rt.getAttachment(name), () =>
    texture2D({ id: `${rt.id}-${name}`, width: rt.width, height: rt.height }),
  );

/** @hime5 effect-three.renderer.render-graph.drawable-pass */
interface DrawablePass {
  readonly rt: RenderTargetHandle;
  readonly scale: number;
  readonly samples?: number | undefined;
  readonly viewport: Option.Option<ViewportRect>;
  readonly syncTextures: () => void;
}

const fitPass = Effect.fn(function* fitPass(pass: DrawablePass, renderer: RendererHostLike) {
  const dims = yield* renderer.getDrawingBufferSize;
  const samples = yield* renderer.getSamples;
  pass.rt.setSamples(pass.samples ?? samples);
  pass.rt.setSize(
    Math.max(WHOLE, Math.round(dims.width * pass.scale)),
    Math.max(WHOLE, Math.round(dims.height * pass.scale)),
  );
  pass.syncTextures();
});

const drawScenePass = Effect.fn(function* drawScenePass(
  pass: DrawablePass,
  { renderer }: NodeFrameContext,
  sceneInput: RenderSceneArg,
): Effect.fn.Return<RenderStats> {
  yield* fitPass(pass, renderer);
  const prevRt = yield* renderer.getRenderTarget;
  yield* renderer.setRenderTarget(pass.rt);
  yield* renderer.setViewport(Option.getOrNull(pass.viewport));
  const stats = yield* renderer.renderScene(sceneInput);
  yield* renderer.setViewport(Option.getOrNull(Option.none()));
  yield* renderer.setRenderTarget(Option.getOrNull(prevRt));
  return stats;
});

class PassNodeState {
  public readonly rt: RenderTargetHandle;
  public scale: number;
  public readonly samples: number | undefined;
  public viewport: Option.Option<ViewportRect> = Option.none();
  public disposed = false;
  readonly #texNodes = new Map<string, TslTexHandle>();
  #ownerOpt: Option.Option<PassGraphNode> = Option.none();

  public constructor(id: string, options: TslPassOptions) {
    this.scale = Math.max(Number.EPSILON, options.resolutionScale ?? WHOLE);
    this.samples = options.samples;
    this.rt = createPassRenderTarget(`${id}-rt`, {
      width: options.width ?? WHOLE,
      height: options.height ?? WHOLE,
      format: options.format ?? "rgba16float",
      hasDepth: true,
    });
  }

  #linkOwner(tex: TslTexHandle): void {
    if (Option.isSome(this.#ownerOpt)) {
      registerAstOwner(tex.ast, this.#ownerOpt.value);
      Object.defineProperty(tex, "source", { value: this.#ownerOpt.value, configurable: true });
    }
  }

  public getTexNode(name = "output"): TslTexHandle {
    return this.#texNodes.getOrInsertComputed(name, () => {
      const tex = tslTexture(resolvePassAttachmentTex(this.rt, name));
      this.#linkOwner(tex);
      return tex;
    });
  }

  public syncTextures(): void {
    for (const [name, tex] of this.#texNodes) {
      tex.value = resolvePassAttachmentTex(this.rt, name);
    }
  }

  public bindOwner(owner: PassGraphNode): void {
    this.#ownerOpt = Option.some(owner);
    for (const tex of this.#texNodes.values()) {
      this.#linkOwner(tex);
    }
  }

  public renderInto(
    frame: NodeFrameContext,
    sceneInput: RenderSceneArg,
  ): Effect.Effect<RenderStats> {
    if (this.disposed) {
      return Effect.succeed(emptyStats(frame));
    }
    return drawScenePass(this, frame, sceneInput);
  }

  public dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.rt.dispose();
    }
  }
}

const makeViewZExpr = (camera: CameraInput, depthTexNode: TslTexHandle): TslFloatExpr => {
  const { near, far } = camera;
  const denom = tslFloat(far).sub(depthTexNode.x.mul(far - near));
  return tslFloat(
    tslFloat(near * far)
      .div(denom.max(MIN_VIEWZ_DENOM))
      .negate(),
  );
};

const withPassClearOptions = (out: RenderSceneArg, options: TslPassOptions): RenderSceneArg => {
  let next = out;
  if (Predicate.isNotUndefined(options.clearColor)) {
    next = { ...next, clearColor: options.clearColor };
  }
  if (Predicate.isNotUndefined(options.clearAlpha)) {
    next = { ...next, clearAlpha: options.clearAlpha };
  }
  return next;
};

const buildPassInputFull = (
  scene: SceneGraphInput,
  camera: CameraInput,
  options: TslPassOptions,
): RenderSceneArg => {
  let out: RenderSceneArg = { scene, camera, materials: options.materials ?? {} };
  if (Predicate.isNotUndefined(options.lights)) {
    out = { ...out, lights: options.lights };
  }
  if (Predicate.isNotUndefined(options.shadowCasters)) {
    out = { ...out, shadowCasters: options.shadowCasters };
  }
  if (Predicate.isNotUndefined(options.textures)) {
    out = { ...out, textures: options.textures };
  }
  return withPassClearOptions(out, options);
};

export const tslPass = (
  scene: SceneGraphInput,
  camera: CameraInput,
  options: TslPassOptions = {},
): PassGraphNode => {
  const id = options.id ?? freshName("scene-pass");
  const state = new PassNodeState(id, options);
  const sceneInput = buildPassInputFull(scene, camera, options);
  const node: PassGraphNode = {
    ...resolveVec4TslExpr(state.getTexNode("output")),
    id,
    kind: "scene-pass",
    scene,
    camera,
    renderTarget: state.rt,
    get disposed(): boolean {
      return state.disposed;
    },
    setMRT: (mrt): PassGraphNode => {
      applyMrtToTarget(state.rt, mrt);
      state.syncTextures();
      return node;
    },
    getTexture: (name = "output"): Option.Option<TextureDescriptor> => state.rt.getAttachment(name),
    getTextureNode: (name = "output"): TslTexHandle => state.getTexNode(name),
    getViewZNode: (): TslFloatExpr => makeViewZExpr(camera, state.getTexNode("depth")),
    setResolutionScale: (scale): PassGraphNode => {
      state.scale = Math.max(Number.EPSILON, scale);
      return node;
    },
    getResolutionScale: (): number => state.scale,
    setViewport: (rect): PassGraphNode => {
      state.viewport = Option.fromNullishOr(rect);
      return node;
    },
    getViewport: (): Option.Option<ViewportRect> => state.viewport,
    updateBefore: (frame): Effect.Effect<RenderStats> => state.renderInto(frame, sceneInput),
    compileAsync: (renderer): Effect.Effect<number> =>
      compilePassSceneMaterials(renderer, scene, options.materials),
    dispose: (): void => {
      state.dispose();
    },
  };
  state.bindOwner(node);
  return node;
};

const isRenderStatsObj = Predicate.compose(
  Predicate.isObject,
  (val): val is RenderStats & typeof val =>
    Predicate.isNumber(val["frame"]) &&
    Predicate.isNumber(val["drawCalls"]) &&
    Predicate.isNumber(val["triangles"]) &&
    Predicate.isNumber(val["instances"]) &&
    Predicate.isString(val["backend"]),
);

/** @hime5 effect-three.post.render-graph.output-cache */
interface OutputCache {
  readonly resolve: (
    outputNode: unknown,
    toneMapping: Option.Option<ToneMappingKind>,
  ) => NodeMaterialHandle;
  readonly dispose: () => void;
}

const makeOutputCache = (): OutputCache => {
  let last: Option.Option<
    Readonly<{ node: unknown; tone: string | undefined; material: NodeMaterialHandle }>
  > = Option.none();
  const dispose = (): void => {
    if (Option.isSome(last)) {
      last.value.material.dispose();
      last = Option.none();
    }
  };
  return {
    resolve: (node, toneMapping): NodeMaterialHandle => {
      const tone = Option.getOrUndefined(toneMapping);
      if (Option.isSome(last) && last.value.node === node && last.value.tone === tone) {
        return last.value.material;
      }
      dispose();
      const output = Option.match(toneMapping, {
        onNone: () => resolveVec4TslExpr(node),
        onSome: (kind) => tslRenderOutput(node, { toneMapping: kind }),
      });
      const material = createQuadMat("render-pipeline-output", output);
      last = Option.some({ node, tone, material });
      return material;
    },
    dispose,
  };
};

const pickToneMapping = (
  renderer: RendererHostLike,
  isTransformed: boolean,
): Effect.Effect<Option.Option<ToneMappingKind>> => {
  if (isTransformed) {
    return Effect.asSome(renderer.getToneMapping);
  }
  return Effect.succeedNone;
};

const runPipelineSteps = Effect.fn(function* runPipelineSteps(
  frame: NodeFrameContext,
  updaters: readonly NodeUpdaterFn[],
): Effect.fn.Return<RenderStats> {
  let lastStats = emptyStats(frame);
  for (const runStep of updaters) {
    const res = yield* runStep(frame);
    if (isRenderStatsObj(res)) {
      lastStats = res;
    }
  }
  return lastStats;
});

export const createRenderPipeline = (
  renderer: RendererHostLike,
  outputNode: unknown,
  options: RenderPipelineOptions = {},
): RenderPipelineHandle => {
  let disposed = false;
  const deps = options.dependencies ?? [];
  const quadCache = makeOutputCache();
  const handle: RenderPipelineHandle = {
    outputNode,
    outputColorTransform: options.outputColorTransform ?? true,
    get disposed(): boolean {
      return disposed;
    },
    render: Effect.gen(function* runPipeline() {
      const frameId = yield* renderer.updateFrame(NOTHING);
      const frame: NodeFrameContext = { renderer, frameId };
      for (const dep of deps) {
        yield* dep.updateBefore(frame);
      }
      const lastStats = yield* runPipelineSteps(frame, collectGraphUpdaters(handle.outputNode));
      const toneMapping = yield* pickToneMapping(renderer, handle.outputColorTransform);
      const outMat = quadCache.resolve(handle.outputNode, toneMapping);
      const activeTarget = yield* renderer.getRenderTarget;
      yield* renderer.renderFullscreenQuad(Option.getOrNull(activeTarget), outMat);
      return { ...lastStats, frame: frameId, drawCalls: lastStats.drawCalls + STEP };
    }),
    dispose: (): void => {
      if (!disposed) {
        disposed = true;
        quadCache.dispose();
      }
    },
  };
  return handle;
};
