import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { depthTexture, renderTarget, texture2D } from "@effect-three/shading/textures";
import { lookupTslResource } from "@effect-three/tsl/tsl";
import type { tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";
import type { Effect } from "effect";

import type {
  MrtAttachmentBlendMode,
  MrtAttachmentSpec,
  NodeMaterialHandle,
  RenderTargetDescriptor,
  RenderTargetHandle,
  RendererHostLike,
  TextureDescriptor,
  TextureFormat,
} from "#/types.ts";

type TslVec4Expr = ReturnType<typeof tslVec4>;

/** @hime5 effect-three.post.pass-target.ast-owners */
const AST_OWNER_MAP = new WeakMap<object, unknown>();

/** @hime5 effect-three.post.pass-target.node-extra-deps */
const NODE_EXTRA_DEPS_MAP = new WeakMap<object, unknown>();

const ownerKey = (ast: object): object => Option.getOrElse(lookupTslResource(ast), () => ast);

export const registerAstOwner = <TOwner extends object>(ast: object, owner: TOwner): TOwner => {
  AST_OWNER_MAP.set(ownerKey(ast), owner);
  return owner;
};

export const registerNodeExtraDeps = <TOwner extends object>(
  owner: TOwner,
  dep: unknown,
): TOwner => {
  NODE_EXTRA_DEPS_MAP.set(owner, dep);
  return owner;
};

const clampDim = (val: number): number => Math.max(WHOLE, Math.trunc(val));

const buildPassTexture = (
  id: string,
  dims: Readonly<{ width: number; height: number }>,
  spec: MrtAttachmentSpec,
): TextureDescriptor =>
  texture2D({
    id: `${id}-${spec.name}`,
    width: dims.width,
    height: dims.height,
    format: spec.format,
    minFilter: spec.filter ?? "linear",
    magFilter: spec.filter ?? "linear",
    wrapS: "clamp-to-edge",
    wrapT: "clamp-to-edge",
    mipmaps: false,
  });

/** @hime5 effect-three.post.pass-target.dims-spec */
export interface PassTargetSpec {
  readonly width: number;
  readonly height: number;
  readonly format: TextureFormat;
  readonly samples?: number;
  readonly hasDepth?: boolean;
}

class PassRenderTargetCore implements RenderTargetHandle {
  public readonly id: string;
  public readonly format: TextureFormat;
  public readonly hasDepth: boolean;
  public readonly colorSpace = "no-color-space" as const;
  readonly #attachmentMap = new Map<string, MrtAttachmentSpec>();
  #width: number;
  #height: number;
  #depthTex: Option.Option<TextureDescriptor>;
  #samples: number;
  #version = NOTHING;
  #disposed = false;

  public constructor(id: string, dims: PassTargetSpec) {
    this.id = id;
    this.format = dims.format;
    this.hasDepth = dims.hasDepth ?? true;
    this.#samples = clampDim(dims.samples ?? WHOLE);
    this.#width = clampDim(dims.width);
    this.#height = clampDim(dims.height);
    this.#attachmentMap.set("output", {
      name: "output",
      format: dims.format,
      filter: "linear",
      blendMode: "material",
    });
    this.#depthTex = Option.none();
    if (this.hasDepth) {
      this.#depthTex = Option.some(
        depthTexture({
          id: `${id}-depth`,
          width: this.#width,
          height: this.#height,
          format: "depth24plus",
        }),
      );
    }
  }

  public get width(): number {
    return this.#width;
  }
  public get height(): number {
    return this.#height;
  }
  public get colorCount(): number {
    return this.#attachmentMap.size;
  }
  public get attachments(): readonly MrtAttachmentSpec[] {
    return [...this.#attachmentMap.values()];
  }
  public get texture(): TextureDescriptor {
    const first = this.#attachmentMap.get("output") ?? { name: "output", format: this.format };
    return buildPassTexture(this.id, { width: this.#width, height: this.#height }, first);
  }
  public get depthTexture(): Option.Option<TextureDescriptor> {
    return this.#depthTex;
  }
  public get version(): number {
    return this.#version;
  }
  public get disposed(): boolean {
    return this.#disposed;
  }

  public get samples(): number {
    return this.#samples;
  }

  public setSamples(samples: number): void {
    const wanted = clampDim(samples);
    if (wanted !== this.#samples) {
      this.#samples = wanted;
      this.#version += STEP;
    }
  }

  public setSize(width: number, height: number): void {
    const safeW = clampDim(width);
    const safeH = clampDim(height);
    if (safeW === this.#width && safeH === this.#height) {
      return;
    }
    this.#width = safeW;
    this.#height = safeH;
    if (Option.isSome(this.#depthTex)) {
      this.#depthTex = Option.some({ ...this.#depthTex.value, width: safeW, height: safeH });
    }
    this.#version += STEP;
  }

  public getAttachment(name: string): Option.Option<TextureDescriptor> {
    if (name === "depth") {
      return this.#depthTex;
    }
    const found = this.#attachmentMap.get(name);
    if (Predicate.isUndefined(found)) {
      return Option.none();
    }
    return Option.some(
      buildPassTexture(this.id, { width: this.#width, height: this.#height }, found),
    );
  }

  public setAttachmentBlendMode(name: string, mode: MrtAttachmentBlendMode): void {
    const existing = this.#attachmentMap.get(name);
    if (Predicate.isNotUndefined(existing)) {
      this.#attachmentMap.set(name, { ...existing, blendMode: mode });
      this.#version += STEP;
    }
  }

  public addAttachment(spec: MrtAttachmentSpec): void {
    this.#attachmentMap.set(spec.name, { ...spec });
    this.#version += STEP;
  }

  public dispose(): void {
    this.#disposed = true;
    this.#version += STEP;
  }

  public toDescriptor(): RenderTargetDescriptor {
    return renderTarget({
      id: this.id,
      width: this.#width,
      height: this.#height,
      samples: this.samples,
      colorCount: this.#attachmentMap.size,
      format: this.format,
      hasDepth: this.hasDepth,
    });
  }
}

export const createPassRenderTarget = (id: string, dims: PassTargetSpec): RenderTargetHandle =>
  new PassRenderTargetCore(id, dims);

export const createQuadMat = (id: string, outputNode: TslVec4Expr): NodeMaterialHandle =>
  createNodeMaterial({
    id,
    outputNode,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  });

/** @hime5 effect-three.post.pass-target.frame-context */
export interface NodeFrameContext {
  readonly renderer: RendererHostLike;
  readonly frameId?: number;
}

/** @hime5 effect-three.post.pass-target.graph-probe */
interface GraphNodeProbe {
  readonly source?: unknown;
  readonly depthNode?: unknown;
  readonly normalNode?: unknown;
  readonly ast?: unknown;
  readonly statements?: unknown;
  readonly updateBefore?: (frame: NodeFrameContext) => Effect.Effect<unknown>;
}

const isGraphProbe = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is GraphNodeProbe =>
    !("updateBefore" in val) || Predicate.isFunction(val.updateBefore),
);

const isAstOrStmtObj = Predicate.compose(
  Predicate.isObject,
  (val): val is Readonly<Record<string, unknown>> & typeof val =>
    "op" in val || "kind" in val || "body" in val,
);

const walkAstTree = (
  raw: unknown,
  step: (node: Readonly<Record<string, unknown>>) => boolean,
  visitGraph: (candidate: unknown) => void,
): unknown => {
  if (EffArray.isArray(raw)) {
    for (const item of raw) {
      walkAstTree(item, step, visitGraph);
    }
    return raw;
  }
  if (isAstOrStmtObj(raw) && step(raw)) {
    visitGraph(AST_OWNER_MAP.get(ownerKey(raw)));
    for (const val of EffRecord.values(raw)) {
      if (EffArray.isArray(val) || isAstOrStmtObj(val)) {
        walkAstTree(val, step, visitGraph);
      }
    }
  }
  return raw;
};

const probeEdges = (item: GraphNodeProbe): readonly unknown[] => [
  item.source,
  item.depthNode,
  item.normalNode,
  NODE_EXTRA_DEPS_MAP.get(item),
];

export const collectGraphUpdaters = (
  root: unknown,
): readonly ((frame: NodeFrameContext) => Effect.Effect<unknown>)[] => {
  const out: ((frame: NodeFrameContext) => Effect.Effect<unknown>)[] = [];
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
    for (const edge of probeEdges(item)) {
      visit(edge);
    }
    walkAstTree(item.ast, markAst, visit);
    walkAstTree(item.statements, markAst, visit);
    if (Predicate.isFunction(item.updateBefore)) {
      const fn = item.updateBefore;
      out.push((frame) => fn(frame));
    }
  };
  visit(root);
  return out;
};
