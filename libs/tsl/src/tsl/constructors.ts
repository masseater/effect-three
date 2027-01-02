import {
  LONE_ITEM,
  NOTHING,
  NO_ITEMS,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Predicate } from "effect";

import {
  boolNode,
  exprOf,
  floatNode,
  intNode,
  mat3Node,
  mat4Node,
  uintNode,
  vec2Node,
  vec3Node,
  vec4Node,
} from "./ast.ts";
import type { Expr, TslAst, TslConstructTag } from "./ast.ts";
import { coerceAst, isExprInput, resizeVectorAst } from "./coerce.ts";
import type { TslInput } from "./coerce.ts";
import type {
  TslFloatVec34Tag,
  TslNumericScalarTag,
  TslScalarValueTag,
  TslTypeTag,
} from "./contract.ts";
import type { TslExpr } from "./fluent/index.ts";
import { tslExpr } from "./fluent/index.ts";
import { attachExprDeps, hoistExprDependencies } from "./scope-state.ts";
import { astTypeOf, isVectorLikeTag } from "./shared.ts";
import { ivec2Node, uvec2Node, uvec3Node } from "./texture-ops.ts";

/** @hime5 effect-three.tsl.constructors.identity-mat3 */
const IDENTITY_MAT3: readonly number[] = [
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

/** @hime5 effect-three.tsl.constructors.identity-mat4 */
const IDENTITY_MAT4: readonly number[] = [
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

const literalScalarAst = (tag: TslScalarValueTag, val: number | boolean): TslAst => {
  if (tag === "bool") {
    return boolNode(Boolean(val)).ast;
  }
  const num = Number(val);
  if (tag === "int") {
    return intNode(num).ast;
  }
  if (tag === "uint") {
    return uintNode(num).ast;
  }
  return floatNode(num).ast;
};

const castOrWrapScalar = <TTag extends TslScalarValueTag>(
  tag: TTag,
  val: TslInput,
): TslExpr<TTag> => {
  if (isExprInput(val)) {
    hoistExprDependencies(val);
    if (val.type === tag) {
      return tslExpr(attachExprDeps(exprOf(tag, val.ast), [val]));
    }
    const resized = exprOf(tag, resizeVectorAst(val.ast, tag));
    return tslExpr(attachExprDeps(resized, [val]));
  }
  return tslExpr(exprOf(tag, literalScalarAst(tag, val)));
};

export const tslFloat = (val: TslInput = NOTHING): TslExpr<"float"> =>
  castOrWrapScalar("float", val);

export const tslInt = (val: TslInput = NOTHING): TslExpr<"int"> => castOrWrapScalar("int", val);

export const tslUInt = (val: TslInput = NOTHING): TslExpr<"uint"> => castOrWrapScalar("uint", val);

export const tslBool = (val: TslInput = false): TslExpr<"bool"> => castOrWrapScalar("bool", val);

const allNumbers = (parts: readonly TslInput[]): parts is readonly number[] => {
  for (const part of parts) {
    if (!Predicate.isNumber(part)) {
      return false;
    }
  }
  return true;
};

const coercePartAst = (part: TslInput, elemTag: TslNumericScalarTag): TslAst => {
  const ast = coerceAst(part, elemTag);
  const tag = astTypeOf(ast);
  if (tag === elemTag || isVectorLikeTag(tag) || tag === "mat3" || tag === "mat4") {
    return ast;
  }
  return { op: "cast", type: elemTag, value: ast };
};

const partsToAst = (
  parts: readonly TslInput[],
  elemTag: TslNumericScalarTag,
): readonly TslAst[] => {
  const out: TslAst[] = [];
  for (const part of parts) {
    out.push(coercePartAst(part, elemTag));
  }
  return out;
};

const buildSinglePartVector = <TTag extends TslConstructTag>(
  tag: TTag,
  part: TslInput,
  elemTag: TslNumericScalarTag,
): TslExpr<TTag> => {
  if (isExprInput(part)) {
    hoistExprDependencies(part);
    if (part.type === tag) {
      return tslExpr(attachExprDeps(exprOf(tag, part.ast), [part]));
    }
    if (isVectorLikeTag(part.type)) {
      const resized = exprOf(tag, resizeVectorAst(part.ast, tag));
      return tslExpr(attachExprDeps(resized, [part]));
    }
  }
  const astParts = partsToAst([part], elemTag);
  return tslExpr(
    attachExprDeps(exprOf(tag, { op: "construct", type: tag, parts: astParts }), [part]),
  );
};

const buildMultiPartVector = <TTag extends TslConstructTag>(
  tag: TTag,
  parts: readonly TslInput[],
  elemTag: TslNumericScalarTag,
): TslExpr<TTag> => {
  const astParts = partsToAst(parts, elemTag);
  return tslExpr(
    attachExprDeps(exprOf(tag, { op: "construct", type: tag, parts: astParts }), parts),
  );
};

const buildVectorCtor = <TTag extends TslConstructTag>(
  spec: Readonly<{
    tag: TTag;
    elemTag: TslNumericScalarTag;
    width: number;
    makeLiteral: (vals: readonly number[]) => Expr<TTag>;
    makeDefault: () => Expr<TTag>;
  }>,
  parts: readonly TslInput[],
): TslExpr<TTag> => {
  if (parts.length === NO_ITEMS) {
    return tslExpr(spec.makeDefault());
  }
  if (parts.length === LONE_ITEM) {
    const first = parts[X_OFFSET] ?? NOTHING;
    if (Predicate.isNumber(first)) {
      return tslExpr(spec.makeLiteral([first, first, first, first]));
    }
    return buildSinglePartVector(spec.tag, first, spec.elemTag);
  }
  if (parts.length === spec.width && allNumbers(parts)) {
    return tslExpr(spec.makeLiteral(parts));
  }
  return buildMultiPartVector(spec.tag, parts, spec.elemTag);
};

export const tslVec2 = (...parts: readonly TslInput[]): TslExpr<"vec2"> =>
  buildVectorCtor(
    {
      tag: "vec2",
      elemTag: "float",
      width: 2,
      makeLiteral: (vals) => vec2Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING),
      makeDefault: () => vec2Node(NOTHING, NOTHING),
    },
    parts,
  );

export const tslVec3 = (...parts: readonly TslInput[]): TslExpr<"vec3"> =>
  buildVectorCtor(
    {
      tag: "vec3",
      elemTag: "float",
      width: 3,
      makeLiteral: (vals) =>
        vec3Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING, vals[Z_OFFSET] ?? NOTHING),
      makeDefault: () => vec3Node(NOTHING, NOTHING, NOTHING),
    },
    parts,
  );

export const tslVec4 = (...parts: readonly TslInput[]): TslExpr<"vec4"> =>
  buildVectorCtor(
    {
      tag: "vec4",
      elemTag: "float",
      width: 4,
      makeLiteral: (vals) =>
        vec4Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING, {
          zz: vals[Z_OFFSET] ?? NOTHING,
          ww: vals[W_OFFSET] ?? WHOLE,
        }),
      makeDefault: () => vec4Node(NOTHING, NOTHING, { zz: 0, ww: 1 }),
    },
    parts,
  );

export const tslIVec2 = (...parts: readonly TslInput[]): TslExpr<"ivec2"> =>
  buildVectorCtor(
    {
      tag: "ivec2",
      elemTag: "int",
      width: 2,
      makeLiteral: (vals) => ivec2Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING),
      makeDefault: () => ivec2Node(NOTHING, NOTHING),
    },
    parts,
  );

export const tslUVec2 = (...parts: readonly TslInput[]): TslExpr<"uvec2"> =>
  buildVectorCtor(
    {
      tag: "uvec2",
      elemTag: "uint",
      width: 2,
      makeLiteral: (vals) => uvec2Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING),
      makeDefault: () => uvec2Node(NOTHING, NOTHING),
    },
    parts,
  );

export const tslUVec3 = (...parts: readonly TslInput[]): TslExpr<"uvec3"> =>
  buildVectorCtor(
    {
      tag: "uvec3",
      elemTag: "uint",
      width: 3,
      makeLiteral: (vals) =>
        uvec3Node(vals[X_OFFSET] ?? NOTHING, vals[Y_OFFSET] ?? NOTHING, vals[Z_OFFSET] ?? NOTHING),
      makeDefault: () => uvec3Node(NOTHING, NOTHING, NOTHING),
    },
    parts,
  );

const isNumberArray = (val: TslInput | readonly number[] | undefined): val is readonly number[] =>
  EffArray.isArray(val);

const collectMatrixCols = (
  cols: readonly (TslInput | readonly number[])[],
  colTag: TslFloatVec34Tag,
): readonly TslAst[] => {
  const astCols: TslAst[] = [];
  for (const col of cols) {
    if (!isNumberArray(col)) {
      astCols.push(coerceAst(col, colTag));
    }
  }
  return astCols;
};

export const tslMat3 = (...cols: readonly (TslInput | readonly number[])[]): TslExpr<"mat3"> => {
  if (cols.length === NO_ITEMS) {
    return tslExpr(mat3Node(IDENTITY_MAT3));
  }
  const first = cols[X_OFFSET];
  if (cols.length === LONE_ITEM && isNumberArray(first)) {
    return tslExpr(mat3Node(first));
  }
  if (cols.length === LONE_ITEM && isExprInput(first) && first.type === "mat3") {
    hoistExprDependencies(first);
    return tslExpr(attachExprDeps(exprOf("mat3", first.ast), [first]));
  }
  const parts = collectMatrixCols(cols, "vec3");
  return tslExpr(attachExprDeps(exprOf("mat3", { op: "construct", type: "mat3", parts }), cols));
};

export const tslMat4 = (...cols: readonly (TslInput | readonly number[])[]): TslExpr<"mat4"> => {
  if (cols.length === NO_ITEMS) {
    return tslExpr(mat4Node(IDENTITY_MAT4));
  }
  const first = cols[X_OFFSET];
  if (cols.length === LONE_ITEM && isNumberArray(first)) {
    return tslExpr(mat4Node(first));
  }
  if (cols.length === LONE_ITEM && isExprInput(first) && first.type === "mat4") {
    hoistExprDependencies(first);
    return tslExpr(attachExprDeps(exprOf("mat4", first.ast), [first]));
  }
  const parts = collectMatrixCols(cols, "vec4");
  return tslExpr(attachExprDeps(exprOf("mat4", { op: "construct", type: "mat4", parts }), cols));
};

export const ensureFluent = (input: TslInput, preferredTag?: TslTypeTag): TslExpr<TslTypeTag> => {
  const ast = coerceAst(input, preferredTag);
  const tag = astTypeOf(ast);
  return tslExpr(attachExprDeps(exprOf(tag, ast), [input]));
};
