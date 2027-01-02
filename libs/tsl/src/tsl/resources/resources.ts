import {
  MAT3_SIZE,
  MAT4_SIZE,
  MIDPOINT,
  NOTHING,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import { attributeNode, exprOf, uniformNode, varyingNode } from "#/tsl/ast.ts";
import type { Expr, TslAst, TslBinding, TslStatement } from "#/tsl/ast.ts";
import type { TslRenderGroup } from "#/tsl/build-types.ts";
import { coerceAst, isExprInput } from "#/tsl/coerce.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import type {
  TslExpr,
  TslMrtHandle,
  TslSampleHandle,
  TslStorageTextureHandle,
  TslTextureHandle,
  TslUniformArrayHandle,
  TslUniformHandle,
  TslVaryingHandle,
} from "#/tsl/fluent/index.ts";
import { tslExpr } from "#/tsl/fluent/index.ts";
import { registerAstResource } from "#/tsl/resource-registry.ts";
import type {
  TslResourceMeta,
  TslTextureResourceKind,
  VaryingInterpolation,
} from "#/tsl/resource-registry.ts";
import { attachExprDeps, recordStatement } from "#/tsl/scope-state.ts";

import {
  cubeDirection,
  defaultCubeDirection,
  faceLayoutOf,
  isTslTexWrapper,
  tslTextureUv,
} from "./cube-direction.ts";
import type { TslTypeTag } from "./cube-direction.ts";
import { freshName, resolveTextureName } from "./texture-names.ts";

export { registerLightBuiltin } from "#/tsl/resource-registry.ts";
export { resolveLightKey } from "./light-key.ts";

/** @hime5 effect-three.tsl.resources.array-length-tags */
const ARRAY_LENGTH_TAGS: Readonly<Record<number, TslTypeTag>> = {
  [VEC2_SIZE]: "vec2",
  [VEC3_SIZE]: "vec3",
  [VEC4_SIZE]: "vec4",
  [MAT3_SIZE]: "mat3",
  [MAT4_SIZE]: "mat4",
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
  return freshName(prefix);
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
      return tslExpr(attachExprDeps(exprOf(elemType, indexAst), [idx]));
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

export const tslVertexColor = (index = NOTHING): TslExpr<"vec4"> => {
  if (index > NOTHING) {
    return tslAttribute(`color${String(index)}`, "vec4");
  }
  return tslAttribute("color", "vec4");
};

const placeVarying = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  name: string,
  interpolation: Option.Option<VaryingInterpolation>,
): TslVaryingHandle<TTag> => {
  const base = tslExpr(varyingNode(expr.type, name));
  const { type, ast: source } = expr;
  registerAstResource(base.ast, { kind: "varying", name, type, source, interpolation });
  return Object.assign(base, {
    name,
    source,
    setInterpolation: (
      kind: VaryingInterpolation["kind"],
      sampling?: VaryingInterpolation["sampling"],
    ) =>
      placeVarying(
        expr,
        `${name}_${kind}_${sampling ?? "normal"}`,
        Option.some({ kind, sampling }),
      ),
  });
};

export const tslVarying = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  explicitName?: string,
): TslVaryingHandle<TTag> => {
  const name = resolveNamed("v_tsl", explicitName);
  return placeVarying(expr, name, Option.none());
};

const isStorageTexHandle = Predicate.compose(
  Predicate.isObject,
  (tex): tex is TslStorageTextureHandle & typeof tex =>
    "isStorage" in tex && tex["isStorage"] === true,
);

const textureResource = (name: string, tex: unknown): TslResourceMeta => {
  if (isStorageTexHandle(tex)) {
    return { kind: "storage", name, format: tex.format, getTexture: (): unknown => tex.value };
  }
  if (isTslTexWrapper(tex)) {
    return { kind: "texture", name, getTexture: (): unknown => tex.value };
  }
  return { kind: "texture", name, getTexture: (): unknown => tex };
};

const withTexture = <TNode extends object>(node: TNode, name: string, tex: unknown): TNode => {
  if (Predicate.isString(tex)) {
    return node;
  }
  return registerAstResource(node, textureResource(name, tex));
};

const makeTextureHandle = (
  initialTex: unknown,
  spec: Readonly<{
    textureName: string;
    ast: TslAst;
    bindingKind: Extract<TslBinding["kind"], "texture" | "texture-volume" | "texture-cube">;
    deps: readonly unknown[];
  }>,
): TslTextureHandle => {
  const base = tslExpr(attachExprDeps(exprOf("vec4", spec.ast), spec.deps));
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
  const uvAst = coerceAst(uv ?? tslTextureUv(tex), "vec2");
  let ast: TslAst = { op: "texture", name: textureName, uv: uvAst };
  if (Predicate.isNotUndefined(lod)) {
    ast = { op: "texture-level", name: textureName, uv: uvAst, lod: coerceAst(lod, "float") };
  }
  return makeTextureHandle(tex, { textureName, ast, bindingKind: "texture", deps: [uv, lod] });
};

export const tslCubeTexture = (tex: unknown, dir?: TslInput, lod?: TslInput): TslTextureHandle => {
  const textureName = resolveTextureName(tex, "t_cube");
  const { isMirrored, isStored } = faceLayoutOf(tex);
  const towards = dir ?? defaultCubeDirection(tex);
  const dirAst = cubeDirection(coerceAst(towards, "vec3"), isMirrored);
  let ast: TslAst = { op: "texture-cube", name: textureName, dir: dirAst, isMirrored, isStored };
  if (Predicate.isNotUndefined(lod)) {
    ast = { ...ast, lod: coerceAst(lod, "float") };
  }
  return makeTextureHandle(tex, {
    textureName,
    ast,
    bindingKind: "texture-cube",
    deps: [towards, lod],
  });
};

const volumeAst = (
  name: string,
  uv: TslAst,
  spec: Readonly<{ lod: TslInput | undefined; isTexel: boolean }>,
): TslAst => {
  const { lod, isTexel } = spec;
  if (Predicate.isUndefined(lod)) {
    return { op: "texture-volume", name, uv, isTexel };
  }
  if (isTexel) {
    return { op: "texture-volume", name, uv, isTexel, lod: coerceAst(lod, "int") };
  }
  return { op: "texture-volume", name, uv, isTexel, lod: coerceAst(lod, "float") };
};

/** @hime5 effect-three.tsl.resources.volume-middle */
const VOLUME_MIDDLE = { type: "vec3", values: [MIDPOINT, MIDPOINT, MIDPOINT] } as const;

export const tslTexture3D = (tex: unknown, uv?: TslInput, lod?: TslInput): TslTextureHandle => {
  const textureName = resolveTextureName(tex, "t_volume");
  let place: TslAst = { op: "literal", ...VOLUME_MIDDLE };
  if (Predicate.isNotUndefined(uv)) {
    place = coerceAst(uv, "vec3");
  }
  return makeTextureHandle(tex, {
    textureName,
    ast: volumeAst(textureName, place, { lod, isTexel: false }),
    bindingKind: "texture-volume",
    deps: [uv, lod],
  });
};

export const tslTexture3DLoad = (
  tex: unknown,
  coord: TslInput,
  lod?: TslInput,
): TslTextureHandle => {
  const textureName = resolveTextureName(tex, "t_volume");
  return makeTextureHandle(tex, {
    textureName,
    ast: volumeAst(textureName, coerceAst(coord, "uvec3"), { lod, isTexel: true }),
    bindingKind: "texture-volume",
    deps: [coord, lod],
  });
};

export const tslTextureLoad = (tex: unknown, coord: TslInput, lod?: TslInput): TslExpr<"vec4"> => {
  const name = resolveTextureName(tex, "t_tex");
  const coordAst = coerceAst(coord, "ivec2");
  let ast: TslAst = { op: "texture-load", name, coord: coordAst };
  if (Predicate.isNotUndefined(lod)) {
    ast = { op: "texture-load", name, coord: coordAst, lod: coerceAst(lod, "int") };
  }
  withTexture(ast, name, tex);
  return tslExpr(attachExprDeps(exprOf("vec4", ast), [coord, lod]));
};

export const tslTextureSize = (tex: unknown, lod?: TslInput): TslExpr<"uvec2"> => {
  const name = resolveTextureName(tex, "t_tex");
  if (isStorageTexHandle(tex)) {
    const sizeAst: TslAst = { op: "texture-size", type: "uvec2", name, isStorage: true };
    return tslExpr(exprOf("uvec2", withTexture(sizeAst, name, tex)));
  }
  let ast: TslAst = { op: "texture-size", type: "uvec2", name };
  if (Predicate.isNotUndefined(lod)) {
    ast = { op: "texture-size", type: "uvec2", name, lod: coerceAst(lod, "int") };
  }
  withTexture(ast, name, tex);
  return tslExpr(attachExprDeps(exprOf("uvec2", ast), [lod]));
};

export const tslTextureStore = (tex: unknown, coord: TslInput, val: TslInput): TslStatement => {
  const name = resolveTextureName(tex, "t_store");
  const stmt: TslStatement = {
    kind: "texture-store",
    name,
    coord: coerceAst(coord, "uvec2"),
    value: coerceAst(val, "vec4"),
  };
  recordStatement(withTexture(stmt, name, tex));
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
    size: (): TslExpr<"uvec2"> => tslTextureSize(handle),
    store: (coord: TslInput, val: TslInput): TslStatement => tslTextureStore(handle, coord, val),
    toBinding: (bindingIndex: number): TslBinding => ({
      name: textureName,
      kind: "storage-texture",
      type: "vec4",
      bindingIndex,
      format,
    }),
  };
  return handle;
};

export const tslSample = (
  sampler: (uv: TslExpr<"vec2">) => TslExpr<TslTypeTag>,
): TslSampleHandle => ({
  kind: "sample",
  sample: (uv: TslInput): TslExpr<TslTypeTag> => {
    const place = exprOf("vec2", coerceAst(uv, "vec2"));
    const uvArg = tslExpr(attachExprDeps(place, [uv]));
    const sampled = sampler(uvArg);
    return tslExpr(attachExprDeps(sampled, [uvArg, sampled]));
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
