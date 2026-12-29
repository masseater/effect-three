import { BYTE_MAX, FOUR, HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { evalAst } from "@effect-three/tsl/tsl";
import { Number as EffNumber, Option, Predicate } from "effect";

import type { MaterialDescriptor, MaterialInput, ToneMappingKind, ViewportRect } from "#/types.ts";

import {
  compareSampledDepth,
  flattenTslUniformValue,
  normalizeMaterialInput,
  resolveHeadlessQuadBounds,
  sampleHeadless2D,
  sampleHeadlessCube,
  sampleHeadlessTexLoad,
  sampleHeadlessTexSize,
} from "./backend-shared.ts";
import type { HeadlessSampleableTex } from "./backend-shared.ts";
import { finalizeHeadlessRgba } from "./headless-shading.ts";
import { hasTextureSubtree } from "./headless-tsl-cache.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import { extractAttachedStatements, extractHookAstNode, isAstNode } from "./material-tsl-hooks.ts";
import type { TslAstParam, TslStatementLike } from "./material-tsl-hooks.ts";

export { extractSampleableFromRawTex as extractSampleableFromRaw } from "./backend-shared.ts";
export type { HeadlessSampleableTex } from "./backend-shared.ts";

/** @hime5 effect-three.renderer.headless-tsl.max-loop */
const MAX_EVAL_LOOP = 256;

/** @hime5 effect-three.renderer.headless-tsl.quad-target */
export interface HeadlessQuadSurface {
  readonly width: number;
  readonly height: number;
  readonly linearBuf: Float32Array;
  readonly colorBuf: Uint8Array;
}

/** @hime5 effect-three.renderer.headless-tsl.eval-env */
type EvalEnvMap = Readonly<{
  uniforms: Readonly<Record<string, readonly number[]>>;
  builtins: Readonly<Record<string, readonly number[]>>;
  locals: Readonly<Record<string, readonly number[]>>;
}>;

/** @hime5 effect-three.renderer.headless-tsl.eval-ctx */
interface PixelEvalCtx {
  readonly env: EvalEnvMap;
  readonly textures: ReadonlyMap<string, HeadlessSampleableTex>;
  readonly hasTexture: (node: TslAstParam) => boolean;
  readonly setLocal: (name: string, val: readonly number[]) => void;
  readonly isBroken: () => boolean;
  readonly setBroken: (flag: boolean) => void;
}

type EvalAstTag = Extract<TslAstParam, { readonly op: "literal" }>["type"];

const makeEvalCtx = (
  base: Readonly<{
    uniforms: Readonly<Record<string, readonly number[]>>;
    builtins: Readonly<Record<string, readonly number[]>>;
    textures: ReadonlyMap<string, HeadlessSampleableTex>;
    texCache: WeakMap<object, boolean>;
  }>,
): PixelEvalCtx => {
  const locals: Record<string, readonly number[]> = {};
  const env: EvalEnvMap = { uniforms: base.uniforms, builtins: base.builtins, locals };
  let broken = false;
  return {
    env,
    textures: base.textures,
    hasTexture: (node: TslAstParam): boolean => hasTextureSubtree(node, base.texCache),
    setLocal: (name: string, val: readonly number[]): void => {
      locals[name] = val;
    },
    isBroken: (): boolean => broken,
    setBroken: (flag: boolean): void => {
      broken = flag;
    },
  };
};

const litOf = (ast: TslAstParam, values: readonly number[]): TslAstParam => {
  let tag: EvalAstTag = "vec4";
  if ("type" in ast) {
    tag = ast.type;
  }
  return { op: "literal", type: tag, values };
};

const sampleTex2DUv = (
  ctx: PixelEvalCtx,
  name: string,
  spec: Readonly<{ uv: readonly number[]; layer: number }>,
): readonly number[] =>
  sampleHeadless2D(ctx.textures.get(name), {
    uVal: spec.uv[ZERO] ?? ZERO,
    vVal: spec.uv[ONE] ?? ZERO,
    layer: spec.layer,
  });

const evalTexMiscOp = (
  ast: TslAstParam,
  ctx: PixelEvalCtx,
  evalChild: (node: TslAstParam) => readonly number[],
): Option.Option<readonly number[]> => {
  if (ast.op === "texture-load") {
    return Option.some(sampleHeadlessTexLoad(ctx.textures.get(ast.name), evalChild(ast.coord)));
  }
  if (ast.op === "texture-size") {
    return Option.some(sampleHeadlessTexSize(ctx.textures.get(ast.name)));
  }
  if (ast.op === "texture-compare") {
    const stored =
      sampleTex2DUv(ctx, ast.name, { uv: evalChild(ast.uv), layer: ZERO })[ZERO] ?? ZERO;
    return Option.some(compareSampledDepth(evalChild(ast.ref)[ZERO] ?? ZERO, stored));
  }
  return Option.none();
};

const evalTexSampleOp = (
  ast: TslAstParam,
  ctx: PixelEvalCtx,
  evalChild: (node: TslAstParam) => readonly number[],
): Option.Option<readonly number[]> => {
  if (ast.op === "texture" || ast.op === "texture-level" || ast.op === "texture-grad") {
    return Option.some(sampleTex2DUv(ctx, ast.name, { uv: evalChild(ast.uv), layer: ZERO }));
  }
  if (ast.op === "texture-array") {
    const layer = Math.trunc(evalChild(ast.layer)[ZERO] ?? ZERO);
    return Option.some(sampleTex2DUv(ctx, ast.name, { uv: evalChild(ast.uv), layer }));
  }
  return Option.none();
};

const evalTextureOp = (
  ast: TslAstParam,
  ctx: PixelEvalCtx,
  evalChild: (node: TslAstParam) => readonly number[],
): Option.Option<readonly number[]> => {
  const sampled = evalTexSampleOp(ast, ctx, evalChild);
  if (Option.isSome(sampled)) {
    return sampled;
  }
  if (ast.op === "texture-cube") {
    return Option.some(sampleHeadlessCube(ctx.textures.get(ast.name), evalChild(ast.dir)));
  }
  return evalTexMiscOp(ast, ctx, evalChild);
};

const mapParts = (
  parts: readonly TslAstParam[],
  evalChild: (node: TslAstParam) => readonly number[],
): readonly TslAstParam[] => {
  const out: TslAstParam[] = [];
  for (const part of parts) {
    out.push(litOf(part, evalChild(part)));
  }
  return out;
};

const rewriteVectorOps = (
  ast: TslAstParam,
  evalChild: (node: TslAstParam) => readonly number[],
): TslAstParam => {
  if (ast.op === "swizzle") {
    return { ...ast, target: litOf(ast.target, evalChild(ast.target)) };
  }
  if (ast.op === "cast") {
    return { ...ast, value: litOf(ast.value, evalChild(ast.value)) };
  }
  if (ast.op === "construct") {
    return { ...ast, parts: mapParts(ast.parts, evalChild) };
  }
  if (ast.op === "index") {
    return {
      ...ast,
      target: litOf(ast.target, evalChild(ast.target)),
      index: litOf(ast.index, evalChild(ast.index)),
    };
  }
  return ast;
};

const rewriteChildrenForEval = (
  ast: TslAstParam,
  evalChild: (node: TslAstParam) => readonly number[],
): TslAstParam => {
  if (ast.op === "binary") {
    return {
      ...ast,
      left: litOf(ast.left, evalChild(ast.left)),
      right: litOf(ast.right, evalChild(ast.right)),
    };
  }
  if (ast.op === "unary") {
    return { ...ast, arg: litOf(ast.arg, evalChild(ast.arg)) };
  }
  if (ast.op === "ternary") {
    return {
      ...ast,
      first: litOf(ast.first, evalChild(ast.first)),
      second: litOf(ast.second, evalChild(ast.second)),
      third: litOf(ast.third, evalChild(ast.third)),
    };
  }
  if (ast.op === "select") {
    return {
      ...ast,
      cond: litOf(ast.cond, evalChild(ast.cond)),
      whenTrue: litOf(ast.whenTrue, evalChild(ast.whenTrue)),
      whenFalse: litOf(ast.whenFalse, evalChild(ast.whenFalse)),
    };
  }
  return rewriteVectorOps(ast, evalChild);
};

const evalAstWithTex = (ast: TslAstParam, ctx: PixelEvalCtx): readonly number[] => {
  if (!ctx.hasTexture(ast)) {
    return evalAst(ast, ctx.env);
  }
  const evalChild = (node: TslAstParam): readonly number[] => evalAstWithTex(node, ctx);
  const texRes = evalTextureOp(ast, ctx, evalChild);
  if (Option.isSome(texRes)) {
    return texRes.value;
  }
  return evalAst(rewriteChildrenForEval(ast, evalChild), ctx.env);
};

const resolveLoopBounds = (
  stmt: TslStatementLike,
  ctx: PixelEvalCtx,
): readonly [number, number] => {
  let start: number = ZERO;
  if (isAstNode(stmt.start)) {
    start = Math.trunc(evalAstWithTex(stmt.start, ctx)[ZERO] ?? ZERO);
  }
  let end = stmt.count ?? ZERO;
  if (isAstNode(stmt.end)) {
    end = Math.trunc(evalAstWithTex(stmt.end, ctx)[ZERO] ?? ZERO);
  }
  return [start, Math.min(end, start + MAX_EVAL_LOOP)];
};

const runLoopStmt = (
  stmt: TslStatementLike,
  ctx: PixelEvalCtx,
  runBlock: (stmts: readonly TslStatementLike[], evalCtx: PixelEvalCtx) => void,
): void => {
  if (Predicate.isUndefined(stmt.indexName)) {
    return;
  }
  const [start, limit] = resolveLoopBounds(stmt, ctx);
  for (let idx = start; idx < limit; idx += ONE) {
    ctx.setLocal(stmt.indexName, [idx]);
    runBlock(stmt.body ?? [], ctx);
    if (ctx.isBroken()) {
      ctx.setBroken(false);
      break;
    }
  }
};

const runBranchStmt = (
  stmt: TslStatementLike,
  ctx: PixelEvalCtx,
  runBlock: (stmts: readonly TslStatementLike[], evalCtx: PixelEvalCtx) => void,
): void => {
  if (stmt.kind === "if" && isAstNode(stmt.cond)) {
    if ((evalAstWithTex(stmt.cond, ctx)[ZERO] ?? ZERO) !== ZERO) {
      runBlock(stmt.thenBody ?? [], ctx);
      return;
    }
    runBlock(stmt.elseBody ?? [], ctx);
    return;
  }
  if (stmt.kind === "loop") {
    runLoopStmt(stmt, ctx, runBlock);
  }
};

const runSingleStmt = (
  stmt: TslStatementLike,
  ctx: PixelEvalCtx,
  runBlock: (stmts: readonly TslStatementLike[], evalCtx: PixelEvalCtx) => void,
): void => {
  if (stmt.kind === "break") {
    ctx.setBroken(true);
    return;
  }
  if (stmt.kind === "let" && Predicate.isNotUndefined(stmt.name) && isAstNode(stmt.value)) {
    ctx.setLocal(stmt.name, evalAstWithTex(stmt.value, ctx));
    return;
  }
  if (stmt.kind === "assign" && Predicate.isNotUndefined(stmt.target) && isAstNode(stmt.value)) {
    ctx.setLocal(stmt.target, evalAstWithTex(stmt.value, ctx));
    return;
  }
  runBranchStmt(stmt, ctx, runBlock);
};

const runStmtBlock = (stmts: readonly TslStatementLike[], ctx: PixelEvalCtx): void => {
  for (const stmt of stmts) {
    if (ctx.isBroken()) {
      return;
    }
    runSingleStmt(stmt, ctx, runStmtBlock);
  }
};

const pickQuadHook = (
  mat: MaterialDescriptor,
): Option.Option<Readonly<{ ast: TslAstParam; stmts: readonly TslStatementLike[] }>> => {
  for (const slot of [mat.hooks.outputNode, mat.hooks.fragmentNode, mat.hooks.colorNode]) {
    if (Option.isSome(slot)) {
      const ast = extractHookAstNode(slot.value);
      if (Option.isSome(ast)) {
        return Option.some({ ast: ast.value, stmts: extractAttachedStatements(slot.value) });
      }
    }
  }
  return Option.none();
};

const writeQuadPixel = (
  surface: HeadlessQuadSurface,
  pxIdx: number,
  spec: Readonly<{
    rgba: readonly [number, number, number, number];
    material: MaterialDescriptor;
    toneMapping: ToneMappingKind;
    exposure: number;
  }>,
): void => {
  const [outR, outG, outB, outA] = finalizeHeadlessRgba(
    { red: spec.rgba[ZERO], green: spec.rgba[ONE], blue: spec.rgba[TWO] },
    spec.rgba[THREE],
    {
      toneMapped: spec.material.toneMapped,
      toneMapping: spec.toneMapping,
      exposure: spec.exposure,
    },
  );
  const off = pxIdx * FOUR;
  surface.linearBuf.set([outR, outG, outB, outA], off);
  surface.colorBuf.set(
    [
      Math.round(EffNumber.clamp(outR, { minimum: ZERO, maximum: ONE }) * BYTE_MAX),
      Math.round(EffNumber.clamp(outG, { minimum: ZERO, maximum: ONE }) * BYTE_MAX),
      Math.round(EffNumber.clamp(outB, { minimum: ZERO, maximum: ONE }) * BYTE_MAX),
      Math.round(outA * BYTE_MAX),
    ],
    off,
  );
};

/** @hime5 effect-three.renderer.headless-tsl.hook-spec */
type QuadHookSpec = Readonly<{ ast: TslAstParam; stmts: readonly TslStatementLike[] }>;

/** @hime5 effect-three.renderer.headless-tsl.eval-res */
type QuadEvalResources = Readonly<{
  uniforms: Readonly<Record<string, readonly number[]>>;
  textures: ReadonlyMap<string, HeadlessSampleableTex>;
  texCache: WeakMap<object, boolean>;
}>;

const evalHookAtPixel = (
  hook: QuadHookSpec,
  base: QuadEvalResources,
  coords: Readonly<{
    px: number;
    py: number;
    bounds: ReturnType<typeof resolveHeadlessQuadBounds>;
  }>,
): readonly [number, number, number, number] => {
  const uVal = (coords.px + HALF - coords.bounds.minX) / coords.bounds.vpW;
  const vVal = (coords.py + HALF - coords.bounds.minY) / coords.bounds.vpH;
  const ctx = makeEvalCtx({
    ...base,
    builtins: {
      uv: [uVal, vVal],
      screenUV: [uVal, vVal],
      screenCoordinate: [coords.px + HALF, coords.py + HALF],
      screenSize: [coords.bounds.vpW, coords.bounds.vpH],
      positionWorld: [uVal * TWO - ONE, vVal * TWO - ONE, ZERO],
      normalWorld: [ZERO, ZERO, ONE],
    },
  });
  runStmtBlock(hook.stmts, ctx);
  const vals = evalAstWithTex(hook.ast, ctx);
  return [
    vals[ZERO] ?? ZERO,
    vals[ONE] ?? vals[ZERO] ?? ZERO,
    vals[TWO] ?? vals[ZERO] ?? ZERO,
    vals[THREE] ?? ONE,
  ];
};

const collectQuadUniformsAndTex = (
  compiled: ReturnType<typeof compileMaterialShaders>,
  resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>,
): QuadEvalResources => {
  const uniforms: Record<string, readonly number[]> = {};
  for (const entry of compiled.userUniforms) {
    uniforms[entry.name] = flattenTslUniformValue(entry.readValue());
  }
  const textures = new Map<string, HeadlessSampleableTex>();
  for (const entry of compiled.userTextures) {
    const resolved = resolveTexture(entry.getTexture());
    if (Option.isSome(resolved)) {
      textures.set(entry.name, resolved.value);
    }
  }
  return { uniforms, textures, texCache: new WeakMap<object, boolean>() };
};

const prepareQuadResources = (
  materialInput: MaterialInput,
  material: MaterialDescriptor,
  spec: Readonly<{
    frameId: number;
    resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
  }>,
): QuadEvalResources => {
  const compiled = compileMaterialShaders({ material: materialInput, fullscreenQuad: true });
  for (const upd of compiled.onObjectUpdates) {
    upd({ object: materialInput, frameId: spec.frameId });
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ object: materialInput, frameId: spec.frameId });
  }
  return collectQuadUniformsAndTex(compiled, spec.resolveTexture);
};

const sampleQuadPixel = (
  hookOpt: Option.Option<QuadHookSpec>,
  res: QuadEvalResources,
  spec: Readonly<{
    px: number;
    py: number;
    bounds: ReturnType<typeof resolveHeadlessQuadBounds>;
    fallback: readonly [number, number, number, number];
  }>,
): readonly [number, number, number, number] => {
  if (Option.isSome(hookOpt)) {
    return evalHookAtPixel(hookOpt.value, res, spec);
  }
  return spec.fallback;
};

export const renderHeadlessFullscreenQuad = (
  surface: HeadlessQuadSurface,
  materialInput: MaterialInput,
  spec: Readonly<{
    viewport: Option.Option<ViewportRect>;
    toneMapping: ToneMappingKind;
    exposure: number;
    frameId: number;
    resolveTexture: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
  }>,
): void => {
  const material = normalizeMaterialInput(materialInput);
  const res = prepareQuadResources(materialInput, material, spec);
  const hookOpt = pickQuadHook(material);
  const bounds = resolveHeadlessQuadBounds(surface, spec.viewport);
  const fallback: readonly [number, number, number, number] = [
    material.color.red,
    material.color.green,
    material.color.blue,
    material.opacity,
  ];
  for (let py = bounds.minY; py < bounds.maxY; py += ONE) {
    for (let px = bounds.minX; px < bounds.maxX; px += ONE) {
      writeQuadPixel(surface, py * surface.width + px, {
        rgba: sampleQuadPixel(hookOpt, res, { px, py, bounds, fallback }),
        material,
        toneMapping: spec.toneMapping,
        exposure: spec.exposure,
      });
    }
  }
};
