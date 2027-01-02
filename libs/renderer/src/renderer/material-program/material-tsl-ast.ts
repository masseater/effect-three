import { Option, Predicate } from "effect";

import { isAstNode } from "#/renderer/material-hooks/index.ts";
import type { TslAstParam } from "#/renderer/material-hooks/index.ts";
import type { UserTextureKind } from "#/renderer/surface-nodes/index.ts";
import { DEPTH_FORMATS } from "#/renderer/targets/index.ts";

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

const isDescriptorProvider = Predicate.compose(
  Predicate.isObject,
  (val): val is DescriptorProvider & typeof val => Predicate.isFunction(val["toDescriptor"]),
);

export const checkTextureValueIsDepth = (raw: unknown): boolean => {
  if (!Predicate.isObject(raw)) {
    return false;
  }
  if ("format" in raw && Predicate.isString(raw["format"])) {
    return DEPTH_FORMATS.has(raw["format"]);
  }
  if (isDescriptorProvider(raw)) {
    const desc = raw.toDescriptor();
    if (Predicate.isObject(desc) && "format" in desc && Predicate.isString(desc["format"])) {
      return DEPTH_FORMATS.has(desc["format"]);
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

const resolveSizeKind = (
  ast: Extract<TslAstParam, { readonly op: "texture-size" }>,
): UserTextureKind => {
  if (ast.isStorage === true) {
    return "storage";
  }
  return "2d";
};

const resolveSpecialTexOpKind = (
  ast: TslAstParam,
): Option.Option<Readonly<{ name: string; kind: UserTextureKind; needsSampler: boolean }>> => {
  if (ast.op === "texture-level") {
    return Option.some({ name: ast.name, kind: resolveTexLevelKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-volume") {
    return Option.some({ name: ast.name, kind: "3d", needsSampler: ast.isTexel !== true });
  }
  if (ast.op === "texture-compare") {
    return Option.some({ name: ast.name, kind: resolveCompareKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-size") {
    return Option.some({ name: ast.name, kind: resolveSizeKind(ast), needsSampler: false });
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
