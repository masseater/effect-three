import { FOUR, NINE, SIXTEEN, THREE, TWO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { TslTypeTag } from "#/types.ts";

import { attributeNode, exprOf, uniformNode, varyingNode } from "./ast.ts";
import type { Expr, TslAst, TslBinding, TslStatement } from "./ast.ts";
import { coerceAst, isExprInput } from "./coerce.ts";
import type { TslInput } from "./coerce.ts";
import { ensureFluent } from "./constructors.ts";
import type {
  TslExpr,
  TslMrtHandle,
  TslSampleHandle,
  TslStorageTextureHandle,
  TslTextureHandle,
  TslUniformArrayHandle,
  TslUniformHandle,
  TslVaryingHandle,
} from "./fluent-types.ts";
import { tslExpr } from "./fluent.ts";
import { nextGlobalName, recordStatement } from "./scope-state.ts";
import type { TslRenderGroup } from "./scope-state.ts";

/** @hime5 effect-three.tsl.resources.tex-kind */
type TslTextureResourceKind = "texture" | "cube";

/** @hime5 effect-three.tsl.resources.meta */
export type TslResourceMeta =
  | Readonly<{
      kind: "uniform";
      name: string;
      type: TslTypeTag;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: "uniform-array";
      name: string;
      type: TslTypeTag;
      readLength: () => number;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: TslTextureResourceKind;
      name: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "storage";
      name: string;
      format: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "varying";
      name: string;
      type: TslTypeTag;
      source: TslAst;
    }>;

/** @hime5 effect-three.tsl.resources.max-name-cache */
const MAX_RESOURCE_NAME_ENTRIES = 4096;

/** @hime5 effect-three.tsl.resources.ast-registry */
const AST_RESOURCE_MAP = new WeakMap<object, TslResourceMeta>();

/** @hime5 effect-three.tsl.resources.name-registry */
const NAME_RESOURCE_MAP = new Map<string, TslResourceMeta>();

const putNameResource = (name: string, meta: TslResourceMeta): void => {
  NAME_RESOURCE_MAP.delete(name);
  NAME_RESOURCE_MAP.set(name, meta);
  if (NAME_RESOURCE_MAP.size > MAX_RESOURCE_NAME_ENTRIES) {
    const oldest = NAME_RESOURCE_MAP.keys().next();
    if (oldest.done !== true) {
      NAME_RESOURCE_MAP.delete(oldest.value);
    }
  }
};

const registerAstResource = (ast: object, meta: TslResourceMeta): void => {
  AST_RESOURCE_MAP.set(ast, meta);
  putNameResource(meta.name, meta);
};

export const lookupTslResource = (astOrName: object | string): Option.Option<TslResourceMeta> => {
  if (Predicate.isString(astOrName)) {
    return Option.fromUndefinedOr(NAME_RESOURCE_MAP.get(astOrName));
  }
  const byAst = AST_RESOURCE_MAP.get(astOrName);
  if (Predicate.isNotUndefined(byAst)) {
    return Option.some(byAst);
  }
  if ("name" in astOrName && Predicate.isString(astOrName.name)) {
    return Option.fromUndefinedOr(NAME_RESOURCE_MAP.get(astOrName.name));
  }
  return Option.none();
};

/** @hime5 effect-three.tsl.resources.array-length-tags */
const ARRAY_LENGTH_TAGS: Readonly<Record<number, TslTypeTag>> = {
  [TWO]: "vec2",
  [THREE]: "vec3",
  [FOUR]: "vec4",
  [NINE]: "mat3",
  [SIXTEEN]: "mat4",
};

const tagFromNumericCollection = (val: unknown): Option.Option<TslTypeTag> => {
  if (EffArray.isArray(val)) {
    return Option.fromUndefinedOr(ARRAY_LENGTH_TAGS[val.length]);
  }
  if (ArrayBuffer.isView(val) && "length" in val && Predicate.isNumber(val.length)) {
    return Option.fromUndefinedOr(ARRAY_LENGTH_TAGS[val.length]);
  }
  return Option.none();
};

const inferVecObjectTag = (val: Readonly<Record<string, unknown>>): TslTypeTag => {
  if ("red" in val && "green" in val && "blue" in val) {
    return "vec3";
  }
  if ("x" in val && "y" in val) {
    if ("zz" in val && "ww" in val) {
      return "vec4";
    }
    if ("zz" in val) {
      return "vec3";
    }
    return "vec2";
  }
  return "float";
};

const inferObjectTag = (val: Readonly<Record<string, unknown>>): TslTypeTag => {
  if ("elements" in val) {
    const elemTag = tagFromNumericCollection(val["elements"]);
    if (Option.isSome(elemTag)) {
      return elemTag.value;
    }
  }
  return inferVecObjectTag(val);
};

const inferCompositeTag = (initial: unknown): TslTypeTag => {
  const collectionTag = tagFromNumericCollection(initial);
  if (Option.isSome(collectionTag)) {
    return collectionTag.value;
  }
  if (isExprInput(initial)) {
    return initial.type;
  }
  if (Predicate.isObject(initial)) {
    return inferObjectTag(initial);
  }
  return "float";
};

const inferUniformTag = (initial: unknown, explicitType?: TslTypeTag): TslTypeTag => {
  if (Predicate.isNotUndefined(explicitType)) {
    return explicitType;
  }
  if (Predicate.isBoolean(initial)) {
    return "bool";
  }
  if (Predicate.isNumber(initial)) {
    return "float";
  }
  return inferCompositeTag(initial);
};

export const tslRenderGroup = (name = "render"): TslRenderGroup => ({
  kind: "render-group",
  name,
});

const resolveNamed = (prefix: string, explicitName?: string): string => {
  if (Predicate.isNotUndefined(explicitName) && explicitName !== "") {
    return explicitName;
  }
  return nextGlobalName(prefix);
};

export const tslUniform = <TVal>(
  initial: TVal,
  explicitType?: TslTypeTag,
  explicitName?: string,
): TslUniformHandle<TslTypeTag, TVal> => {
  const tag = inferUniformTag(initial, explicitType);
  const name = resolveNamed("u_tsl", explicitName);
  const base = tslExpr(uniformNode(tag, name));
  const handle: TslUniformHandle<TslTypeTag, TVal> = Object.assign(base, {
    name,
    value: initial,
    toBinding: (bindingIndex: number): TslBinding => ({
      name,
      kind: "uniform",
      type: tag,
      bindingIndex,
    }),
    setGroup: (group: TslRenderGroup): TslUniformHandle<TslTypeTag, TVal> => {
      handle.group = group;
      return handle;
    },
  });
  registerAstResource(base.ast, {
    kind: "uniform",
    name,
    type: tag,
    readValue: (): unknown => handle.value,
  });
  return handle;
};

export const tslUniformArray = <TTag extends TslTypeTag, TVal = unknown>(
  values: readonly TVal[],
  elemType: TTag,
  explicitName?: string,
): TslUniformArrayHandle<TTag, TVal> => {
  const name = resolveNamed("u_arr", explicitName);
  const targetAst: TslAst = { op: "uniform", type: elemType, name };
  const handle: TslUniformArrayHandle<TTag, TVal> = {
    kind: "uniform-array",
    name,
    type: elemType,
    ast: targetAst,
    length: values.length,
    values,
    element: (idx: TslInput): TslExpr<TTag> => {
      const indexAst: TslAst = {
        op: "index",
        type: elemType,
        target: targetAst,
        index: coerceAst(idx, "int"),
      };
      return tslExpr(exprOf(elemType, indexAst));
    },
    toBinding: (bindingIndex: number): TslBinding => ({
      name,
      kind: "uniform-array",
      type: elemType,
      bindingIndex,
      length: handle.values.length,
    }),
  };
  registerAstResource(targetAst, {
    kind: "uniform-array",
    name,
    type: elemType,
    readLength: (): number => handle.values.length,
    readValue: (): unknown => handle.values,
  });
  return handle;
};

export const tslAttribute = <TTag extends TslTypeTag>(name: string, type: TTag): TslExpr<TTag> =>
  tslExpr(attributeNode(type, name));

export const tslVarying = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  explicitName?: string,
): TslVaryingHandle<TTag> => {
  const name = resolveNamed("v_tsl", explicitName);
  const base = tslExpr(varyingNode(expr.type, name));
  registerAstResource(base.ast, { kind: "varying", name, type: expr.type, source: expr.ast });
  return Object.assign(base, { name, source: expr.ast });
};

const resolveTextureName = (tex: unknown, prefix: string): string => {
  if (Predicate.isString(tex) && tex !== "") {
    return tex;
  }
  if (Predicate.isObject(tex)) {
    if ("textureName" in tex && Predicate.isString(tex["textureName"])) {
      return tex["textureName"];
    }
    if ("name" in tex && Predicate.isString(tex["name"]) && tex["name"] !== "") {
      return tex["name"];
    }
  }
  return nextGlobalName(prefix);
};

const isStorageTexHandle = (tex: unknown): tex is TslStorageTextureHandle =>
  Predicate.isObject(tex) && "isStorage" in tex && tex["isStorage"] === true;

const makeTextureHandle = (
  initialTex: unknown,
  spec: Readonly<{ textureName: string; ast: TslAst; bindingKind: "texture" | "texture-cube" }>,
): TslTextureHandle => {
  const base = tslExpr(exprOf("vec4", spec.ast));
  const handle = Object.assign(base, {
    textureName: spec.textureName,
    value: initialTex,
    toBinding: (bindingIndex: number): TslBinding => ({
      name: spec.textureName,
      kind: spec.bindingKind,
      type: "vec4",
      bindingIndex,
    }),
  });
  let kind: TslTextureResourceKind = "texture";
  if (spec.bindingKind === "texture-cube") {
    kind = "cube";
  }
  registerAstResource(spec.ast, {
    kind,
    name: spec.textureName,
    getTexture: (): unknown => handle.value,
  });
  return handle;
};

export const tslTexture = (tex: unknown, uv?: TslInput, lod?: TslInput): TslTextureHandle => {
  const textureName = resolveTextureName(tex, "t_tex");
  let uvAst: TslAst = { op: "builtin", type: "vec2", name: "uv" };
  if (Predicate.isNotUndefined(uv)) {
    uvAst = coerceAst(uv, "vec2");
  }
  let ast: TslAst = { op: "texture", name: textureName, uv: uvAst };
  if (Predicate.isNotUndefined(lod)) {
    ast = { op: "texture-level", name: textureName, uv: uvAst, lod: coerceAst(lod, "float") };
  }
  return makeTextureHandle(tex, { textureName, ast, bindingKind: "texture" });
};

export const tslCubeTexture = (tex: unknown, dir?: TslInput, lod?: TslInput): TslTextureHandle => {
  const textureName = resolveTextureName(tex, "t_cube");
  let dirAst: TslAst = { op: "builtin", type: "vec3", name: "normalWorld" };
  if (Predicate.isNotUndefined(dir)) {
    dirAst = coerceAst(dir, "vec3");
  }
  let ast: TslAst = { op: "texture-cube", name: textureName, dir: dirAst };
  if (Predicate.isNotUndefined(lod)) {
    ast = { op: "texture-cube", name: textureName, dir: dirAst, lod: coerceAst(lod, "float") };
  }
  return makeTextureHandle(tex, { textureName, ast, bindingKind: "texture-cube" });
};

export const tslTextureLoad = (tex: unknown, coord: TslInput, lod?: TslInput): TslExpr<"vec4"> => {
  const name = resolveTextureName(tex, "t_tex");
  const coordAst = coerceAst(coord, "ivec2");
  if (Predicate.isNotUndefined(lod)) {
    const ast: TslAst = {
      op: "texture-load",
      name,
      coord: coordAst,
      lod: coerceAst(lod, "int"),
    };
    return tslExpr(exprOf("vec4", ast));
  }
  return tslExpr(exprOf("vec4", { op: "texture-load", name, coord: coordAst }));
};

export const tslTextureSize = (tex: unknown, lod?: TslInput): TslExpr<"uvec2"> => {
  const name = resolveTextureName(tex, "t_tex");
  if (isStorageTexHandle(tex)) {
    return tslExpr(exprOf("uvec2", { op: "texture-size", type: "uvec2", name, isStorage: true }));
  }
  if (Predicate.isNotUndefined(lod)) {
    const ast: TslAst = { op: "texture-size", type: "uvec2", name, lod: coerceAst(lod, "int") };
    return tslExpr(exprOf("uvec2", ast));
  }
  return tslExpr(exprOf("uvec2", { op: "texture-size", type: "uvec2", name }));
};

export const tslTextureStore = (tex: unknown, coord: TslInput, val: TslInput): TslStatement => {
  const name = resolveTextureName(tex, "t_store");
  const stmt: TslStatement = {
    kind: "texture-store",
    name,
    coord: coerceAst(coord, "uvec2"),
    value: coerceAst(val, "vec4"),
  };
  recordStatement(stmt);
  return stmt;
};

export const tslStorageTexture = (
  tex: unknown,
  format = "rgba16float",
): TslStorageTextureHandle => {
  const textureName = resolveTextureName(tex, "t_store");
  const handle: TslStorageTextureHandle = {
    kind: "storage-texture",
    isStorage: true,
    textureName,
    format,
    value: tex,
    size: (): TslExpr<"uvec2"> =>
      tslExpr(
        exprOf("uvec2", { op: "texture-size", type: "uvec2", name: textureName, isStorage: true }),
      ),
    store: (coord: TslInput, val: TslInput): TslStatement =>
      tslTextureStore(textureName, coord, val),
    toBinding: (bindingIndex: number): TslBinding => ({
      name: textureName,
      kind: "storage-texture",
      type: "vec4",
      bindingIndex,
      format,
    }),
  };
  putNameResource(textureName, {
    kind: "storage",
    name: textureName,
    format,
    getTexture: (): unknown => handle.value,
  });
  return handle;
};

export const tslSample = (
  sampler: (uv: TslExpr<"vec2">) => TslExpr<TslTypeTag>,
): TslSampleHandle => ({
  kind: "sample",
  sample: (uv: TslInput): TslExpr<TslTypeTag> => {
    const uvExpr = ensureFluent(uv, "vec2");
    return sampler(tslExpr(exprOf("vec2", uvExpr.ast)));
  },
});

export const tslMrt = (
  attachments: Readonly<Record<string, TslExpr<TslTypeTag>>>,
): TslMrtHandle => {
  const blends: Record<string, unknown> = {};
  const normalized: Record<string, TslExpr<TslTypeTag>> = {};
  for (const [key, val] of EffRecord.toEntries(attachments)) {
    if (isExprInput(val)) {
      normalized[key] = val;
    }
  }
  const handle: TslMrtHandle = {
    kind: "mrt",
    attachments: normalized,
    blendModes: blends,
    setBlendMode: (name: string, mode: unknown): TslMrtHandle => {
      blends[name] = mode;
      return handle;
    },
    get: (name: string): TslExpr<TslTypeTag> | undefined => normalized[name],
  };
  return handle;
};
