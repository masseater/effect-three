import { ONE, ZERO } from "@effect-three/core/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { texture2D } from "@effect-three/shading/textures";
import { tslExpr, tslFloat, tslTexture } from "@effect-three/tsl/tsl";
import type { tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option, Predicate, Record as EffRecord } from "effect";

import type {
  CameraInput,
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
  ViewportRect,
} from "#/types.ts";

import type { NodeFrameContext } from "./display-nodes.ts";
import { compilePassSceneMaterials, resolveVec4TslExpr } from "./display-shaders.ts";
import {
  createPassRenderTarget,
  lookupAstOwner,
  lookupTexNameOwner,
  registerOwnedTex,
  unregisterTexNameOwner,
} from "./pass-target.ts";

type TslTexHandle = ReturnType<typeof tslTexture>;
type TslFloatExpr = ReturnType<typeof tslFloat>;
type TslVec4Expr = ReturnType<typeof tslVec4>;
/** @hime5 effect-three.post.render-graph.node-updater-fn */
type NodeUpdaterFn = (frame: NodeFrameContext) => Effect.Effect<unknown>;
type RenderSceneArg = Parameters<RendererHostLike["renderScene"]>[0];

/** @hime5 effect-three.post.render-graph.min-viewz-denom */
const MIN_VIEWZ_DENOM = 0.0001;

/** @hime5 effect-three.post.render-graph.pass-counter */
const PASS_COUNTER = { id: ZERO };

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

/** @hime5 effect-three.post.render-graph.graph-probe */
interface GraphNodeProbe {
  readonly source?: unknown;
  readonly depthNode?: unknown;
  readonly normalNode?: unknown;
  readonly ast?: unknown;
  readonly statements?: unknown;
  readonly updateBefore?: NodeUpdaterFn;
}

const resolveBlendMode = (raw: unknown): MrtAttachmentBlendMode => {
  if (raw === "none" || raw === "normal" || raw === "material") {
    return raw;
  }
  return "material";
};

const applyMrtToTarget = (rt: RenderTargetHandle, mrt: PassMrtInput): void => {
  const blends = mrt.blendModes ?? {};
  for (const name of EffRecord.keys(mrt.attachments)) {
    const mode = resolveBlendMode(blends[name]);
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
  frame: frame.frameId ?? ZERO,
  drawCalls: ZERO,
  triangles: ZERO,
  instances: ZERO,
  backend: frame.renderer.backend,
});

const resolvePassAttachmentTex = (rt: RenderTargetHandle, name: string): TextureDescriptor =>
  Option.getOrElse(rt.getAttachment(name), () =>
    texture2D({ id: `${rt.id}-${name}`, width: rt.width, height: rt.height }),
  );

class PassNodeState {
  public readonly rt: RenderTargetHandle;
  public scale: number;
  public viewport: Option.Option<ViewportRect> = Option.none();
  public disposed = false;
  readonly #texNodes = new Map<string, TslTexHandle>();
  #ownerOpt: Option.Option<PassGraphNode> = Option.none();

  public constructor(id: string, options: TslPassOptions) {
    this.scale = Math.max(Number.EPSILON, options.resolutionScale ?? ONE);
    this.rt = createPassRenderTarget(`${id}-rt`, {
      width: options.width ?? ONE,
      height: options.height ?? ONE,
      format: options.format ?? "rgba8unorm",
      samples: options.samples ?? ZERO,
      hasDepth: true,
    });
  }

  #linkOwner(tex: TslTexHandle): void {
    if (Option.isSome(this.#ownerOpt)) {
      registerOwnedTex(tex, this.#ownerOpt.value);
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
    const { rt, scale, viewport } = this;
    const sync = (): void => {
      this.syncTextures();
    };
    return Effect.gen(function* runScenePass() {
      const dims = yield* frame.renderer.getDrawingBufferSize;
      rt.setSize(
        Math.max(ONE, Math.round(dims.width * scale)),
        Math.max(ONE, Math.round(dims.height * scale)),
      );
      sync();
      const prevRt = yield* frame.renderer.getRenderTarget;
      yield* frame.renderer.setRenderTarget(rt);
      yield* frame.renderer.setViewport(Option.getOrNull(viewport));
      const stats = yield* frame.renderer.renderScene(sceneInput);
      yield* frame.renderer.setViewport(Option.getOrNull(Option.none()));
      yield* frame.renderer.setRenderTarget(Option.getOrNull(prevRt));
      return stats;
    });
  }

  public dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.rt.dispose();
      for (const tex of this.#texNodes.values()) {
        unregisterTexNameOwner(tex.textureName);
      }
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

const buildPassInputFull = (
  scene: SceneGraphInput,
  camera: CameraInput,
  options: TslPassOptions,
): RenderSceneArg => {
  let out: RenderSceneArg = { scene, camera, materials: options.materials ?? {} };
  if (Predicate.isNotUndefined(options.lights)) {
    out = { ...out, lights: options.lights };
  }
  if (Predicate.isNotUndefined(options.textures)) {
    out = { ...out, textures: options.textures };
  }
  if (Predicate.isNotUndefined(options.clearColor)) {
    out = { ...out, clearColor: options.clearColor };
  }
  if (Predicate.isNotUndefined(options.clearAlpha)) {
    out = { ...out, clearAlpha: options.clearAlpha };
  }
  return out;
};

export const tslPass = (
  scene: SceneGraphInput,
  camera: CameraInput,
  options: TslPassOptions = {},
): PassGraphNode => {
  PASS_COUNTER.id += ONE;
  const id = options.id ?? `scene-pass-${String(PASS_COUNTER.id)}`;
  const state = new PassNodeState(id, options);
  const sceneInput = buildPassInputFull(scene, camera, options);
  const node: PassGraphNode = {
    ...tslExpr({ type: "vec4", ast: state.getTexNode("output").ast }),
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

const isGraphProbe = (val: unknown): val is GraphNodeProbe => Predicate.isObject(val);

const isRenderStatsObj = (val: unknown): val is RenderStats =>
  Predicate.isObject(val) &&
  Predicate.isNumber(val["frame"]) &&
  Predicate.isNumber(val["drawCalls"]) &&
  Predicate.isNumber(val["triangles"]) &&
  Predicate.isNumber(val["instances"]) &&
  Predicate.isString(val["backend"]);

const isAstOrStmtObj = (val: unknown): val is Readonly<Record<string, unknown>> =>
  Predicate.isObject(val) && ("op" in val || "kind" in val || "body" in val);

const emitAstNodeOwners = (
  ast: Readonly<Record<string, unknown>>,
  visitGraph: (candidate: unknown) => void,
): void => {
  visitGraph(lookupAstOwner(ast));
  if (Predicate.isString(ast["name"])) {
    visitGraph(lookupTexNameOwner(ast["name"]));
  }
};

const walkAstTree = (
  raw: unknown,
  step: (node: Readonly<Record<string, unknown>>) => boolean,
  visitGraph: (candidate: unknown) => void,
): void => {
  if (EffArray.isArray(raw)) {
    for (const item of raw) {
      walkAstTree(item, step, visitGraph);
    }
    return;
  }
  if (!isAstOrStmtObj(raw) || !step(raw)) {
    return;
  }
  emitAstNodeOwners(raw, visitGraph);
  for (const val of EffRecord.values(raw)) {
    if (EffArray.isArray(val) || isAstOrStmtObj(val)) {
      walkAstTree(val, step, visitGraph);
    }
  }
};

const visitProbeEdges = (
  item: GraphNodeProbe,
  visit: (node: unknown) => void,
  markAst: (ast: Readonly<Record<string, unknown>>) => boolean,
): void => {
  visit(item.source);
  visit(item.depthNode);
  visit(item.normalNode);
  walkAstTree(item.ast, markAst, visit);
  walkAstTree(item.statements, markAst, visit);
};

const collectGraphUpdaters = (root: unknown): readonly NodeUpdaterFn[] => {
  const out: NodeUpdaterFn[] = [];
  const seen = new Set<unknown>();
  const seenAst = new Set<object>();
  const markAst = (ast: Readonly<Record<string, unknown>>): boolean => {
    if (seenAst.has(ast)) {
      return false;
    }
    seenAst.add(ast);
    return true;
  };
  const visit = (item: unknown): void => {
    if (!isGraphProbe(item) || seen.has(item)) {
      return;
    }
    seen.add(item);
    visitProbeEdges(item, visit, markAst);
    if (Predicate.isFunction(item.updateBefore)) {
      const fn = item.updateBefore;
      out.push((frame) => fn(frame));
    }
  };
  visit(root);
  return out;
};

const makeQuadMatCache = (): Readonly<{
  resolve: (outputNode: unknown, transform: boolean) => NodeMaterialHandle;
  dispose: () => void;
}> => {
  let lastNode: unknown = Option.none();
  let lastTransform = false;
  let lastMat: Option.Option<NodeMaterialHandle> = Option.none();
  const dispose = (): void => {
    if (Option.isSome(lastMat)) {
      lastMat.value.dispose();
      lastMat = Option.none();
    }
  };
  return {
    resolve: (outputNode, transform): NodeMaterialHandle => {
      if (Option.isSome(lastMat) && lastNode === outputNode && lastTransform === transform) {
        return lastMat.value;
      }
      dispose();
      const next = createNodeMaterial({
        id: "render-pipeline-output",
        outputNode: resolveVec4TslExpr(outputNode),
        toneMapped: transform,
        depthTest: false,
        depthWrite: false,
      });
      lastNode = outputNode;
      lastTransform = transform;
      lastMat = Option.some(next);
      return next;
    },
    dispose,
  };
};

const runPipelineSteps = (
  frame: NodeFrameContext,
  updaters: readonly NodeUpdaterFn[],
): Effect.Effect<RenderStats> =>
  Effect.gen(function* execSteps() {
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
  const quadCache = makeQuadMatCache();
  const handle: RenderPipelineHandle = {
    outputNode,
    outputColorTransform: options.outputColorTransform ?? true,
    get disposed(): boolean {
      return disposed;
    },
    render: Effect.gen(function* runPipeline() {
      const frameId = yield* renderer.updateFrame(ZERO);
      const frame: NodeFrameContext = { renderer, frameId };
      for (const dep of deps) {
        yield* dep.updateBefore(frame);
      }
      const updaters = collectGraphUpdaters(handle.outputNode);
      const lastStats = yield* runPipelineSteps(frame, updaters);
      const outMat = quadCache.resolve(handle.outputNode, handle.outputColorTransform);
      yield* renderer.renderFullscreenQuad(Option.getOrNull(Option.none()), outMat);
      return { ...lastStats, frame: frameId, drawCalls: lastStats.drawCalls + ONE };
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
