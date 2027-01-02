import { NOTHING } from "@effect-three/numbers";
import { Predicate } from "effect";

import { exprOf } from "./ast.ts";
import type { Expr, TslAst, TslBuiltinName, TslStatement } from "./ast.ts";
import type {
  TslFloatVec23Tag,
  TslIntScalarTag,
  TslIntVec2Tag,
  TslNumericScalarTag,
  TslTypeTag,
} from "./contract.ts";

const truncUint = (value: number): number => Math.max(NOTHING, Math.trunc(value));

export const ivec2Node = (x: number, y: number): Expr<"ivec2"> =>
  exprOf("ivec2", { op: "literal", type: "ivec2", values: [Math.trunc(x), Math.trunc(y)] });

export const uvec2Node = (x: number, y: number): Expr<"uvec2"> =>
  exprOf("uvec2", { op: "literal", type: "uvec2", values: [truncUint(x), truncUint(y)] });

export const uvec3Node = (x: number, y: number, zz: number): Expr<"uvec3"> =>
  exprOf("uvec3", {
    op: "literal",
    type: "uvec3",
    values: [truncUint(x), truncUint(y), truncUint(zz)],
  });

export const composeIvec2 = (x: Expr<"int">, y: Expr<"int">): Expr<"ivec2"> =>
  exprOf("ivec2", { op: "construct", type: "ivec2", parts: [x.ast, y.ast] });

export const composeUvec2 = (x: Expr<"uint">, y: Expr<"uint">): Expr<"uvec2"> =>
  exprOf("uvec2", { op: "construct", type: "uvec2", parts: [x.ast, y.ast] });

export const composeUvec3 = (x: Expr<"uint">, y: Expr<"uint">, zz: Expr<"uint">): Expr<"uvec3"> =>
  exprOf("uvec3", { op: "construct", type: "uvec3", parts: [x.ast, y.ast, zz.ast] });

export const composeMat3 = (
  col0: Expr<"vec3">,
  col1: Expr<"vec3">,
  col2: Expr<"vec3">,
): Expr<"mat3"> =>
  exprOf("mat3", { op: "construct", type: "mat3", parts: [col0.ast, col1.ast, col2.ast] });

export const castNode = <TTag extends TslTypeTag>(
  type: TTag,
  value: Expr<TslTypeTag>,
): Expr<TTag> => exprOf(type, { op: "cast", type, value: value.ast });

export const indexNode = <TTag extends TslTypeTag>(
  type: TTag,
  target: Expr<TslTypeTag>,
  index: Expr<TslIntScalarTag>,
): Expr<TTag> => exprOf(type, { op: "index", type, target: target.ast, index: index.ast });

export const builtinNode = <TTag extends TslTypeTag>(
  type: TTag,
  name: TslBuiltinName,
  key?: string,
): Expr<TTag> => {
  if (Predicate.isNotUndefined(key)) {
    return exprOf(type, { op: "builtin", type, name, key });
  }
  return exprOf(type, { op: "builtin", type, name });
};

export const textureLoadNode = (
  name: string,
  coord: Expr<TslIntVec2Tag>,
  lod?: Expr<TslIntScalarTag>,
): Expr<"vec4"> => {
  if (Predicate.isNotUndefined(lod)) {
    return exprOf("vec4", { op: "texture-load", name, coord: coord.ast, lod: lod.ast });
  }
  return exprOf("vec4", { op: "texture-load", name, coord: coord.ast });
};

export const textureLevelNode = (
  name: string,
  uv: Expr<TslFloatVec23Tag>,
  lod: Expr<"float">,
): Expr<"vec4"> =>
  exprOf("vec4", {
    op: "texture-level",
    name,
    uv: uv.ast,
    lod: lod.ast,
    isCube: uv.type === "vec3",
  });

export const textureGradNode = (
  name: string,
  uv: Expr<"vec2">,
  grads: Readonly<{ ddx: Expr<"vec2">; ddy: Expr<"vec2"> }>,
): Expr<"vec4"> =>
  exprOf("vec4", {
    op: "texture-grad",
    name,
    uv: uv.ast,
    ddx: grads.ddx.ast,
    ddy: grads.ddy.ast,
  });

export const textureGatherNode = (
  name: string,
  uv: Expr<"vec2">,
  component: number,
): Expr<"vec4"> =>
  exprOf("vec4", {
    op: "texture-gather",
    name,
    uv: uv.ast,
    component: truncUint(component),
  });

export const textureCompareNode = (
  name: string,
  uv: Expr<"vec2">,
  ref: Expr<"float">,
): Expr<"float"> => exprOf("float", { op: "texture-compare", name, uv: uv.ast, ref: ref.ast });

export const textureSizeNode = (
  name: string,
  options: Readonly<{
    lod?: Expr<TslIntScalarTag>;
    isStorage?: boolean;
    type?: TslIntVec2Tag;
  }> = {},
): Expr<TslIntVec2Tag> => {
  const outType = options.type ?? "uvec2";
  const base: TslAst = { op: "texture-size", type: outType, name };
  if (Predicate.isNotUndefined(options.lod) && options.isStorage === true) {
    return exprOf(outType, { ...base, lod: options.lod.ast, isStorage: true });
  }
  if (Predicate.isNotUndefined(options.lod)) {
    return exprOf(outType, { ...base, lod: options.lod.ast });
  }
  if (options.isStorage === true) {
    return exprOf(outType, { ...base, isStorage: true });
  }
  return exprOf(outType, base);
};

export const textureArrayNode = (
  name: string,
  uv: Expr<"vec2">,
  spec: Readonly<{ layer: Expr<TslNumericScalarTag>; lod?: Expr<"float"> }>,
): Expr<"vec4"> => {
  if (Predicate.isNotUndefined(spec.lod)) {
    return exprOf("vec4", {
      op: "texture-array",
      name,
      uv: uv.ast,
      layer: spec.layer.ast,
      lod: spec.lod.ast,
    });
  }
  return exprOf("vec4", { op: "texture-array", name, uv: uv.ast, layer: spec.layer.ast });
};

export const cubeTextureNode = (
  name: string,
  dir: Expr<"vec3">,
  lod?: Expr<"float">,
): Expr<"vec4"> => {
  if (Predicate.isNotUndefined(lod)) {
    return exprOf("vec4", { op: "texture-cube", name, dir: dir.ast, lod: lod.ast });
  }
  return exprOf("vec4", { op: "texture-cube", name, dir: dir.ast });
};

export const breakStmt = (): TslStatement => ({ kind: "break" });

export const discardStmt = (): TslStatement => ({ kind: "discard" });

export const textureStoreStmt = (
  name: string,
  coord: Expr<TslIntVec2Tag>,
  value: Expr<"vec4">,
): TslStatement => ({
  kind: "texture-store",
  name,
  coord: coord.ast,
  value: value.ast,
});

export const dynamicLoopStmt = (
  indexName: string,
  bounds: Readonly<{ start: Expr<TslIntScalarTag>; end: Expr<TslIntScalarTag> }>,
  body: readonly TslStatement[],
): TslStatement => ({
  kind: "loop",
  count: 0,
  indexName,
  body,
  start: bounds.start.ast,
  end: bounds.end.ast,
});
