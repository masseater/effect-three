import { ZERO } from "@effect-three/core/numbers";

import type { TslStage, TslTypeTag } from "#/types.ts";

/** @hime5 effect-three.tsl.ast.barrier-scope */
export type TslBarrierScope = "workgroup" | "storage";

export type TslVectorTag = Extract<TslTypeTag, "vec2" | "vec3" | "vec4">;

export type TslShaderStage = Exclude<TslStage, "compute">;

/** @hime5 effect-three.tsl.ast.binary-op */
export type TslBinaryOp =
  | "add"
  | "sub"
  | "mul"
  | "div"
  | "mod"
  | "pow"
  | "min"
  | "max"
  | "dot"
  | "cross"
  | "step"
  | "atan2"
  | "reflect"
  | "eq"
  | "neq"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "and"
  | "or";

/** @hime5 effect-three.tsl.ast.unary-op */
export type TslUnaryOp =
  | "neg"
  | "not"
  | "abs"
  | "sqrt"
  | "inverseSqrt"
  | "sin"
  | "cos"
  | "acos"
  | "tanh"
  | "exp"
  | "exp2"
  | "log2"
  | "sign"
  | "floor"
  | "fract"
  | "normalize"
  | "length"
  | "dpdx"
  | "dpdy"
  | "fwidth";

/** @hime5 effect-three.tsl.ast.ternary-op */
export type TslTernaryOp = "mix" | "clamp" | "smoothstep" | "refract";

/** @hime5 effect-three.tsl.ast.node */
export type TslAst =
  | { readonly op: "literal"; readonly type: TslTypeTag; readonly values: readonly number[] }
  | { readonly op: "uniform"; readonly type: TslTypeTag; readonly name: string }
  | { readonly op: "attribute"; readonly type: TslTypeTag; readonly name: string }
  | { readonly op: "varying"; readonly type: TslTypeTag; readonly name: string }
  | { readonly op: "var"; readonly type: TslTypeTag; readonly name: string }
  | { readonly op: "construct"; readonly type: TslVectorTag; readonly parts: readonly TslAst[] }
  | {
      readonly op: "storage";
      readonly type: TslTypeTag;
      readonly name: string;
      readonly index: TslAst;
    }
  | { readonly op: "texture"; readonly name: string; readonly uv: TslAst }
  | {
      readonly op: "binary";
      readonly type: TslTypeTag;
      readonly kind: TslBinaryOp;
      readonly left: TslAst;
      readonly right: TslAst;
    }
  | {
      readonly op: "unary";
      readonly type: TslTypeTag;
      readonly kind: TslUnaryOp;
      readonly arg: TslAst;
    }
  | {
      readonly op: "ternary";
      readonly type: TslTypeTag;
      readonly kind: TslTernaryOp;
      readonly first: TslAst;
      readonly second: TslAst;
      readonly third: TslAst;
    }
  | {
      readonly op: "select";
      readonly type: TslTypeTag;
      readonly cond: TslAst;
      readonly whenTrue: TslAst;
      readonly whenFalse: TslAst;
    }
  | {
      readonly op: "swizzle";
      readonly type: TslTypeTag;
      readonly target: TslAst;
      readonly mask: string;
    }
  | {
      readonly op: "call";
      readonly type: TslTypeTag;
      readonly fnName: string;
      readonly args: readonly TslAst[];
    };

/** @hime5 effect-three.tsl.ast.statement */
export type TslStatement =
  | { readonly kind: "let"; readonly name: string; readonly value: TslAst }
  | { readonly kind: "assign"; readonly target: string; readonly value: TslAst }
  | {
      readonly kind: "atomic-add";
      readonly buffer: string;
      readonly index: TslAst;
      readonly delta: TslAst;
    }
  | { readonly kind: "barrier"; readonly scope: TslBarrierScope }
  | {
      readonly kind: "if";
      readonly cond: TslAst;
      readonly thenBody: readonly TslStatement[];
      readonly elseBody: readonly TslStatement[];
    }
  | {
      readonly kind: "loop";
      readonly count: number;
      readonly indexName: string;
      readonly body: readonly TslStatement[];
    }
  | {
      readonly kind: "switch";
      readonly expr: TslAst;
      readonly cases: readonly Readonly<{ match: number; body: readonly TslStatement[] }>[];
      readonly fallback: readonly TslStatement[];
    }
  | { readonly kind: "return"; readonly value: TslAst };

/** @hime5 effect-three.tsl.ast.fn-def */
export interface TslFnDef {
  readonly name: string;
  readonly returnType: TslTypeTag;
  readonly params: readonly Readonly<{ name: string; type: TslTypeTag }>[];
  readonly body: readonly TslStatement[];
}

/** @hime5 effect-three.tsl.ast.binding */
export interface TslBinding {
  readonly name: string;
  readonly kind: "uniform" | "storage" | "texture" | "sampler";
  readonly type: TslTypeTag;
  readonly bindingIndex: number;
  readonly atomic?: boolean;
}

/** @hime5 effect-three.tsl.ast.stage-io */
export interface TslStageIo {
  readonly name: string;
  readonly type: TslTypeTag;
  readonly location: number;
}

/** @hime5 effect-three.tsl.ast.program */
export interface TslProgram {
  readonly stage: TslStage;
  readonly entryName: string;
  readonly bindings: readonly TslBinding[];
  readonly helpers: readonly TslFnDef[];
  readonly statements: readonly TslStatement[];
  readonly output: TslAst;
  readonly workgroupSize: readonly [number, number, number];
  readonly attributes?: readonly TslStageIo[];
  readonly varyings?: readonly TslStageIo[];
}

export interface Expr<TTag extends TslTypeTag> {
  readonly type: TTag;
  readonly ast: TslAst;
}

export const exprOf = <TTag extends TslTypeTag>(type: TTag, ast: TslAst): Expr<TTag> => ({
  type,
  ast,
});

export const floatNode = (value: number): Expr<"float"> =>
  exprOf("float", { op: "literal", type: "float", values: [value] });

export const intNode = (value: number): Expr<"int"> =>
  exprOf("int", { op: "literal", type: "int", values: [Math.trunc(value)] });

export const uintNode = (value: number): Expr<"uint"> =>
  exprOf("uint", { op: "literal", type: "uint", values: [Math.max(ZERO, Math.trunc(value))] });

export const boolNode = (value: boolean): Expr<"bool"> =>
  exprOf("bool", { op: "literal", type: "bool", values: [Number(value)] });

export const vec2Node = (x: number, y: number): Expr<"vec2"> =>
  exprOf("vec2", { op: "literal", type: "vec2", values: [x, y] });

export const vec3Node = (x: number, y: number, zz: number): Expr<"vec3"> =>
  exprOf("vec3", { op: "literal", type: "vec3", values: [x, y, zz] });

export const vec4Node = (
  x: number,
  y: number,
  rest: Readonly<{ zz: number; ww: number }>,
): Expr<"vec4"> =>
  exprOf("vec4", { op: "literal", type: "vec4", values: [x, y, rest.zz, rest.ww] });

export const mat3Node = (elements: readonly number[]): Expr<"mat3"> =>
  exprOf("mat3", { op: "literal", type: "mat3", values: elements });

export const mat4Node = (elements: readonly number[]): Expr<"mat4"> =>
  exprOf("mat4", { op: "literal", type: "mat4", values: elements });

export const uniformNode = <TTag extends TslTypeTag>(type: TTag, name: string): Expr<TTag> =>
  exprOf(type, { op: "uniform", type, name });

export const attributeNode = <TTag extends TslTypeTag>(type: TTag, name: string): Expr<TTag> =>
  exprOf(type, { op: "attribute", type, name });

export const varyingNode = <TTag extends TslTypeTag>(type: TTag, name: string): Expr<TTag> =>
  exprOf(type, { op: "varying", type, name });

export const varRefNode = <TTag extends TslTypeTag>(type: TTag, name: string): Expr<TTag> =>
  exprOf(type, { op: "var", type, name });

export const storageLoadNode = <TTag extends TslTypeTag>(
  type: TTag,
  name: string,
  index: Expr<"uint">,
): Expr<TTag> => exprOf(type, { op: "storage", type, name, index: index.ast });

export const textureSampleNode = (name: string, uv: Expr<"vec2">): Expr<"vec4"> =>
  exprOf("vec4", { op: "texture", name, uv: uv.ast });
