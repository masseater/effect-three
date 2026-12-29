import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { depthTexture, renderTarget, texture2D } from "@effect-three/shading/textures";
import { tslDot, tslFloat, tslUv, tslVec2, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import type { tslTexture, tslUniform } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate } from "effect";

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

import { resolveSampleableTexture, resolveVec4TslExpr } from "./display-shaders.ts";

type TslVec2Expr = ReturnType<typeof tslVec2>;
type TslVec3Expr = ReturnType<typeof tslVec3>;
type TslVec4Expr = ReturnType<typeof tslVec4>;
type TslFloatExpr = ReturnType<typeof tslFloat>;
type TslTexHandle = ReturnType<typeof tslTexture>;
type TslFloatUniform = ReturnType<typeof tslUniform<number>>;

/** @hime5 effect-three.post.pass-target.ast-owners */
const AST_OWNER_MAP = new WeakMap<object, unknown>();

/** @hime5 effect-three.post.pass-target.tex-name-owners */
const TEX_NAME_OWNER_MAP = new Map<string, WeakRef<object>>();

/** @hime5 effect-three.post.pass-target.diag-unit */
const DIAG = Math.SQRT1_2;

/** @hime5 effect-three.post.pass-target.gtao-dirs */
const GTAO_DIRS: readonly (readonly [number, number])[] = [
  [ONE, ZERO],
  [DIAG, DIAG],
  [ZERO, ONE],
  [-DIAG, DIAG],
  [-ONE, ZERO],
  [-DIAG, -DIAG],
  [ZERO, -ONE],
  [DIAG, -DIAG],
];

/** @hime5 effect-three.post.pass-target.shader-consts */
const QUAD_CONST = {
  gtaoRadiusStep: 0.002,
  gtaoMinThick: 0.001,
  gtaoDepthGain: 8,
  gtaoNormBias: 0.15,
  gtaoMinFalloff: 0.0001,
  gtaoNormEps: 0.0001,
  fxaaLumaR: 0.2126,
  fxaaLumaG: 0.7152,
  fxaaLumaB: 0.0722,
  fxaaContrastMin: 0.0312,
  fxaaContrastRel: 0.125,
  fxaaReduceMul: 0.03125,
  fxaaReduceMin: 0.0078125,
  fxaaSpanMax: 8,
  fxaaTapA: -0.16666666666666666,
  fxaaTapB: 0.16666666666666666,
  half: 0.5,
} as const;

export const registerAstOwner = (ast: object, owner: unknown): void => {
  AST_OWNER_MAP.set(ast, owner);
};

export const lookupAstOwner = (ast: unknown): unknown => {
  if (!Predicate.isObject(ast)) {
    return Option.getOrUndefined(Option.none());
  }
  return AST_OWNER_MAP.get(ast);
};

const registerTexNameOwner = (name: string, owner: object): void => {
  TEX_NAME_OWNER_MAP.set(name, new WeakRef(owner));
};

export const unregisterTexNameOwner = (name: string): void => {
  TEX_NAME_OWNER_MAP.delete(name);
};

export const lookupTexNameOwner = (name: string): unknown => {
  const ref = TEX_NAME_OWNER_MAP.get(name);
  if (Predicate.isUndefined(ref)) {
    return Option.getOrUndefined(Option.none());
  }
  const resolved = ref.deref();
  if (Predicate.isUndefined(resolved)) {
    TEX_NAME_OWNER_MAP.delete(name);
  }
  return resolved;
};

const clampDim = (val: number): number => Math.max(ONE, Math.trunc(val));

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
  readonly samples: number;
  readonly hasDepth?: boolean;
}

class PassRenderTargetCore implements RenderTargetHandle {
  public readonly id: string;
  public readonly format: TextureFormat;
  public readonly hasDepth: boolean;
  public readonly colorSpace = "no-color-space" as const;
  public readonly samples: number;
  readonly #attachmentMap = new Map<string, MrtAttachmentSpec>();
  #width: number;
  #height: number;
  #depthTex: Option.Option<TextureDescriptor>;
  #version = ZERO;
  #disposed = false;

  public constructor(id: string, dims: PassTargetSpec) {
    this.id = id;
    this.format = dims.format;
    this.hasDepth = dims.hasDepth ?? true;
    this.samples = clampDim(dims.samples);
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
    this.#version += ONE;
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
      this.#version += ONE;
    }
  }

  public addAttachment(spec: MrtAttachmentSpec): void {
    this.#attachmentMap.set(spec.name, { ...spec });
    this.#version += ONE;
  }

  public dispose(): void {
    this.#disposed = true;
    this.#version += ONE;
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

export const registerOwnedTex = (texNode: TslTexHandle, owner: object): void => {
  registerAstOwner(texNode.ast, owner);
  registerTexNameOwner(texNode.textureName, owner);
};

export const runOffscreenQuadStep = (
  renderer: RendererHostLike,
  spec: Readonly<{
    rt: RenderTargetHandle;
    texNode: TslTexHandle;
    scale: number;
    prepare: (dims: Readonly<{ width: number; height: number }>) => NodeMaterialHandle;
  }>,
): Effect.Effect<void> =>
  Effect.gen(function* execQuad() {
    const dims = yield* renderer.getDrawingBufferSize;
    const targetW = Math.max(ONE, Math.round(dims.width * spec.scale));
    const targetH = Math.max(ONE, Math.round(dims.height * spec.scale));
    spec.rt.setSize(targetW, targetH);
    spec.texNode.value = spec.rt.texture;
    const mat = spec.prepare({ width: targetW, height: targetH });
    yield* renderer.renderFullscreenQuad(spec.rt, mat);
  });

const sampleDepthAt = (
  depthTexOpt: Option.Option<TslTexHandle>,
  fallback: TslFloatExpr,
  uvExpr: TslVec2Expr,
): TslFloatExpr => {
  if (Option.isSome(depthTexOpt)) {
    return tslFloat(depthTexOpt.value.sample(uvExpr).x);
  }
  return fallback;
};

const accumulateGtaoDir = (
  ctx: Readonly<{
    depthTexOpt: Option.Option<TslTexHandle>;
    centerDepth: TslFloatExpr;
    normalVec: TslVec3Expr;
    stepRadius: TslFloatExpr;
    safeThick: TslFloatExpr;
    uDistExp: TslFloatUniform;
  }>,
  dir: readonly [number, number],
): TslFloatExpr => {
  const [dirX, dirY] = dir;
  const offset = tslVec2(dirX, dirY).mul(ctx.stepRadius);
  const tapDepth = sampleDepthAt(ctx.depthTexOpt, ctx.centerDepth, tslVec2(tslUv().add(offset)));
  const delta = ctx.centerDepth.sub(tapDepth);
  const falloff = tslFloat(ONE)
    .sub(delta.abs().div(ctx.safeThick))
    .clamp(QUAD_CONST.gtaoMinFalloff, ONE)
    .pow(ctx.uDistExp);
  const normalProj = ctx.normalVec.x
    .mul(dirX)
    .add(ctx.normalVec.y.mul(dirY))
    .mul(QUAD_CONST.gtaoNormBias);
  const horizon = delta.mul(QUAD_CONST.gtaoDepthGain).add(normalProj).clamp(ZERO, ONE);
  return tslFloat(horizon.mul(falloff));
};

const sumGtaoOcclusion = (ctx: Parameters<typeof accumulateGtaoDir>[0]): TslFloatExpr => {
  let occ = tslFloat(ZERO);
  for (const dir of GTAO_DIRS) {
    occ = tslFloat(occ.add(accumulateGtaoDir(ctx, dir)));
  }
  return occ;
};

export const buildGtaoTslExpr = (
  depthInput: unknown,
  normalInput: unknown,
  uniforms: Readonly<{
    uRadius: TslFloatUniform;
    uThickness: TslFloatUniform;
    uDistExp: TslFloatUniform;
    uScale: TslFloatUniform;
  }>,
): TslVec4Expr => {
  const depthTexOpt = resolveSampleableTexture(depthInput);
  const centerDepth = sampleDepthAt(
    depthTexOpt,
    tslFloat(resolveVec4TslExpr(depthInput).x),
    tslUv(),
  );
  const rawNorm = resolveVec4TslExpr(normalInput).xyz.mul(TWO).sub(ONE);
  const normalVec = tslVec3(rawNorm.add(tslVec3(ZERO, ZERO, QUAD_CONST.gtaoNormEps)).normalize());
  const occ = sumGtaoOcclusion({
    depthTexOpt,
    centerDepth,
    normalVec,
    stepRadius: tslFloat(uniforms.uRadius.mul(QUAD_CONST.gtaoRadiusStep)),
    safeThick: tslFloat(uniforms.uThickness.max(QUAD_CONST.gtaoMinThick)),
    uDistExp: uniforms.uDistExp,
  });
  const aoVal = tslFloat(ONE).sub(occ.div(GTAO_DIRS.length).mul(uniforms.uScale)).clamp(ZERO, ONE);
  return tslVec4(aoVal, aoVal, aoVal, ONE);
};

const fxaaLumaTsl = (rgb: TslVec3Expr): TslFloatExpr =>
  tslDot(rgb, tslVec3(QUAD_CONST.fxaaLumaR, QUAD_CONST.fxaaLumaG, QUAD_CONST.fxaaLumaB));

const sampleOffsetLuma = (
  tex: TslTexHandle,
  uv: TslVec2Expr,
  offset: TslVec2Expr,
): TslFloatExpr => {
  const sample = tex.sample(uv.add(offset));
  return fxaaLumaTsl(tslVec3(sample.xyz));
};

const computeFxaaDirection = (
  lumas: Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }>,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): TslVec2Expr => {
  const dir = tslVec2(
    lumas.nw.add(lumas.ne).sub(lumas.sw.add(lumas.se)).negate(),
    lumas.nw.add(lumas.sw).sub(lumas.ne.add(lumas.se)),
  );
  const sum = lumas.nw.add(lumas.ne).add(lumas.sw).add(lumas.se);
  const reduce = sum.mul(QUAD_CONST.fxaaReduceMul).max(QUAD_CONST.fxaaReduceMin);
  const invScale = tslFloat(ONE).div(dir.x.abs().min(dir.y.abs()).add(reduce));
  const scaled = dir.mul(invScale).clamp(-QUAD_CONST.fxaaSpanMax, QUAD_CONST.fxaaSpanMax);
  return tslVec2(scaled.mul(uTexelStep));
};

const sampleFxaaCornerLumas = (
  tex: TslTexHandle,
  uv: TslVec2Expr,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }> => {
  const negX = uTexelStep.x.negate();
  const negY = uTexelStep.y.negate();
  return {
    nw: sampleOffsetLuma(tex, uv, tslVec2(negX, negY)),
    ne: sampleOffsetLuma(tex, uv, tslVec2(uTexelStep.x, negY)),
    sw: sampleOffsetLuma(tex, uv, tslVec2(negX, uTexelStep.y)),
    se: sampleOffsetLuma(tex, uv, tslVec2(uTexelStep.x, uTexelStep.y)),
  };
};

const computeFxaaLumaRange = (
  lumaM: TslFloatExpr,
  lumas: Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }>,
): Readonly<{ range: TslFloatExpr; lumaMax: TslFloatExpr }> => {
  const minTop = lumas.nw.min(lumas.ne);
  const minBot = lumas.sw.min(lumas.se);
  const lumaMin = lumaM.min(minTop.min(minBot));
  const maxTop = lumas.nw.max(lumas.ne);
  const maxBot = lumas.sw.max(lumas.se);
  const lumaMax = tslFloat(lumaM.max(maxTop.max(maxBot)));
  return { range: tslFloat(lumaMax.sub(lumaMin)), lumaMax };
};

const resolveFxaaFilteredRgb = (
  tex: TslTexHandle,
  spec: Readonly<{
    uv: TslVec2Expr;
    colM: TslVec4Expr;
    clamped: TslVec2Expr;
    range: TslFloatExpr;
    lumaMax: TslFloatExpr;
  }>,
): TslVec3Expr => {
  const tapA = tex.sample(spec.uv.add(spec.clamped.mul(QUAD_CONST.fxaaTapA))).xyz;
  const tapB = tex.sample(spec.uv.add(spec.clamped.mul(QUAD_CONST.fxaaTapB))).xyz;
  const aaRgb = tslVec3(tapA.add(tapB).mul(QUAD_CONST.half));
  const threshold = spec.lumaMax.mul(QUAD_CONST.fxaaContrastRel).max(QUAD_CONST.fxaaContrastMin);
  const useAa = spec.range.greaterThanEqual(threshold);
  return tslVec3(useAa.select(aaRgb, tslVec3(spec.colM.xyz)));
};

export const buildFxaaTslExpr = (
  input: unknown,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): TslVec4Expr => {
  const texOpt = resolveSampleableTexture(input);
  if (Option.isNone(texOpt)) {
    return resolveVec4TslExpr(input);
  }
  const uv = tslUv();
  const colM = texOpt.value.sample(uv);
  const lumas = sampleFxaaCornerLumas(texOpt.value, uv, uTexelStep);
  const stats = computeFxaaLumaRange(fxaaLumaTsl(tslVec3(colM.xyz)), lumas);
  const clamped = computeFxaaDirection(lumas, uTexelStep);
  const outRgb = resolveFxaaFilteredRgb(texOpt.value, { uv, colM, clamped, ...stats });
  return tslVec4(outRgb, colM.ww);
};
