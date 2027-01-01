import { Option, Predicate } from "effect";

import { isAstNode } from "./material-tsl-hooks.ts";
import type { TslAstParam, UserTextureKind } from "./material-tsl-hooks.ts";

/** @hime5 effect-three.renderer.material-tsl-ast.child-keys */
const AST_CHILD_KEYS: readonly string[] = [
  "left",
  "right",
  "arg",
  "first",
  "second",
  "third",
  "cond",
  "whenTrue",
  "whenFalse",
  "target",
  "index",
  "value",
  "uv",
  "lod",
  "layer",
  "dir",
  "coord",
  "ref",
  "ddx",
  "ddy",
];

/** @hime5 effect-three.renderer.material-tsl-ast.simple-tex-ops */
const SIMPLE_TEX_OP_TABLE: Readonly<
  Record<string, Readonly<{ kind: UserTextureKind; needsSampler: boolean }>>
> = {
  texture: { kind: "2d", needsSampler: true },
  "texture-grad": { kind: "2d", needsSampler: true },
  "texture-gather": { kind: "2d", needsSampler: true },
  "texture-array": { kind: "2d-array", needsSampler: true },
  "texture-cube": { kind: "cube", needsSampler: true },
  "texture-load": { kind: "2d", needsSampler: false },
};

/** @hime5 effect-three.renderer.material-tsl-ast.desc-fn */
interface DescriptorProvider {
  readonly toDescriptor: () => unknown;
}

const isDescriptorProvider = (val: unknown): val is DescriptorProvider =>
  Predicate.isObject(val) && Predicate.isFunction(val["toDescriptor"]);

const isDepthFormatStr = (fmt: string): boolean =>
  fmt === "depth16unorm" || fmt === "depth24plus" || fmt === "depth32float";

export const checkTextureValueIsDepth = (raw: unknown): boolean => {
  if (!Predicate.isObject(raw)) {
    return false;
  }
  if ("format" in raw && Predicate.isString(raw["format"])) {
    return isDepthFormatStr(raw["format"]);
  }
  if (isDescriptorProvider(raw)) {
    const desc = raw.toDescriptor();
    if (Predicate.isObject(desc) && "format" in desc && Predicate.isString(desc["format"])) {
      return isDepthFormatStr(desc["format"]);
    }
  }
  return false;
};

const listChildArrays = (ast: TslAstParam): readonly TslAstParam[] => {
  if ("parts" in ast) {
    return ast.parts;
  }
  if ("args" in ast) {
    return ast.args;
  }
  return [];
};

export const childAstNodes = (ast: TslAstParam): readonly TslAstParam[] => {
  const out: TslAstParam[] = [];
  const rec: Readonly<Record<string, unknown>> = ast;
  for (const key of AST_CHILD_KEYS) {
    const candidate = rec[key];
    if (isAstNode(candidate)) {
      out.push(candidate);
    }
  }
  out.push(...listChildArrays(ast));
  return out;
};

const resolveTexLevelKind = (
  ast: Extract<TslAstParam, { readonly op: "texture-level" }>,
): UserTextureKind => {
  if (ast.isCube === true) {
    return "cube";
  }
  if (Predicate.isNotUndefined(ast.layer)) {
    return "2d-array";
  }
  return "2d";
};

const resolveCompareKind = (
  ast: Extract<TslAstParam, { readonly op: "texture-compare" }>,
): UserTextureKind => {
  if (ast.isCube === true) {
    return "cube-compare";
  }
  return "depth-compare";
};

const resolveSpecialTexOpKind = (
  ast: TslAstParam,
): Option.Option<Readonly<{ name: string; kind: UserTextureKind; needsSampler: boolean }>> => {
  if (ast.op === "texture-level") {
    return Option.some({ name: ast.name, kind: resolveTexLevelKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-compare") {
    return Option.some({ name: ast.name, kind: resolveCompareKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-size") {
    let kind: UserTextureKind = "2d";
    if (ast.isStorage === true) {
      kind = "storage";
    }
    return Option.some({ name: ast.name, kind, needsSampler: false });
  }
  return Option.none();
};

export const resolveTexOpKind = (
  ast: TslAstParam,
): Option.Option<Readonly<{ name: string; kind: UserTextureKind; needsSampler: boolean }>> => {
  const simple = SIMPLE_TEX_OP_TABLE[ast.op];
  if (Predicate.isNotUndefined(simple) && "name" in ast) {
    return Option.some({ name: ast.name, ...simple });
  }
  return resolveSpecialTexOpKind(ast);
};
