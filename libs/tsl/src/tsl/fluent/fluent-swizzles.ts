import { exprOf } from "#/tsl/ast.ts";
import type { Expr } from "#/tsl/ast.ts";
import type { TslNumericScalarTag, TslTypeTag } from "#/tsl/contract.ts";
import { attachExprDeps, hoistExprDependencies } from "#/tsl/scope-state.ts";

import type { TslExpr, TslSwizzles, TslVec2Tag, TslVec3Tag } from "./fluent-types.ts";
import { swizzleScalarTag, swizzleVec2Tag, swizzleVec3Tag } from "./swizzle-tags.ts";

export type { TslTypeTag } from "#/tsl/contract.ts";

/** @hime5 effect-three.tsl.fluent-swizzles.wrap */
export type FluentWrap = <TOut extends TslTypeTag>(node: Expr<TOut>) => TslExpr<TOut>;

const makeSwizzlers = (
  expr: Expr<TslTypeTag>,
  wrap: FluentWrap,
): Readonly<{
  s1: (mask: string) => TslExpr<TslNumericScalarTag>;
  s2: (mask: string) => TslExpr<TslVec2Tag>;
  s3: (mask: string) => TslExpr<TslVec3Tag>;
  s4: (mask: string) => TslExpr<"vec4">;
}> => ({
  s1: (mask): TslExpr<TslNumericScalarTag> => {
    hoistExprDependencies(expr);
    const tag = swizzleScalarTag(expr.type);
    return wrap(
      attachExprDeps(exprOf(tag, { op: "swizzle", type: tag, target: expr.ast, mask }), [expr]),
    );
  },
  s2: (mask): TslExpr<TslVec2Tag> => {
    hoistExprDependencies(expr);
    const tag = swizzleVec2Tag(expr.type);
    return wrap(
      attachExprDeps(exprOf(tag, { op: "swizzle", type: tag, target: expr.ast, mask }), [expr]),
    );
  },
  s3: (mask): TslExpr<TslVec3Tag> => {
    hoistExprDependencies(expr);
    const tag = swizzleVec3Tag(expr.type);
    return wrap(
      attachExprDeps(exprOf(tag, { op: "swizzle", type: tag, target: expr.ast, mask }), [expr]),
    );
  },
  s4: (mask): TslExpr<"vec4"> => {
    hoistExprDependencies(expr);
    return wrap(
      attachExprDeps(exprOf("vec4", { op: "swizzle", type: "vec4", target: expr.ast, mask }), [
        expr,
      ]),
    );
  },
});

type ScalarSwizzles = Pick<
  TslSwizzles,
  "x" | "y" | "zz" | "ww" | "red" | "green" | "blue" | "alpha"
>;

type Vec2Swizzles = Pick<
  TslSwizzles,
  "xx" | "xy" | "xz" | "xw" | "yx" | "yy" | "yz" | "yw" | "zx" | "zy" | "zw" | "rg"
>;

type Vec34Swizzles = Pick<
  TslSwizzles,
  "xyz" | "xyw" | "xzy" | "yzx" | "zyx" | "xyzw" | "xyww" | "rgb" | "rgba"
>;

const makeScalarSwizzles = (
  s1: (mask: string) => TslExpr<TslNumericScalarTag>,
): ScalarSwizzles => ({
  get x(): TslExpr<TslNumericScalarTag> {
    return s1("x");
  },
  get y(): TslExpr<TslNumericScalarTag> {
    return s1("y");
  },
  get zz(): TslExpr<TslNumericScalarTag> {
    return s1("z");
  },
  get ww(): TslExpr<TslNumericScalarTag> {
    return s1("w");
  },
  get red(): TslExpr<TslNumericScalarTag> {
    return s1("r");
  },
  get green(): TslExpr<TslNumericScalarTag> {
    return s1("g");
  },
  get blue(): TslExpr<TslNumericScalarTag> {
    return s1("b");
  },
  get alpha(): TslExpr<TslNumericScalarTag> {
    return s1("a");
  },
});

const makeVec2Swizzles = (s2: (mask: string) => TslExpr<TslVec2Tag>): Vec2Swizzles => ({
  get xx(): TslExpr<TslVec2Tag> {
    return s2("xx");
  },
  get xy(): TslExpr<TslVec2Tag> {
    return s2("xy");
  },
  get xz(): TslExpr<TslVec2Tag> {
    return s2("xz");
  },
  get xw(): TslExpr<TslVec2Tag> {
    return s2("xw");
  },
  get yx(): TslExpr<TslVec2Tag> {
    return s2("yx");
  },
  get yy(): TslExpr<TslVec2Tag> {
    return s2("yy");
  },
  get yz(): TslExpr<TslVec2Tag> {
    return s2("yz");
  },
  get yw(): TslExpr<TslVec2Tag> {
    return s2("yw");
  },
  get zx(): TslExpr<TslVec2Tag> {
    return s2("zx");
  },
  get zy(): TslExpr<TslVec2Tag> {
    return s2("zy");
  },
  get zw(): TslExpr<TslVec2Tag> {
    return s2("zw");
  },
  get rg(): TslExpr<TslVec2Tag> {
    return s2("rg");
  },
});

const makeVec34Swizzles = (
  s3: (mask: string) => TslExpr<TslVec3Tag>,
  s4: (mask: string) => TslExpr<"vec4">,
): Vec34Swizzles => ({
  get xyz(): TslExpr<TslVec3Tag> {
    return s3("xyz");
  },
  get xyw(): TslExpr<TslVec3Tag> {
    return s3("xyw");
  },
  get xzy(): TslExpr<TslVec3Tag> {
    return s3("xzy");
  },
  get yzx(): TslExpr<TslVec3Tag> {
    return s3("yzx");
  },
  get zyx(): TslExpr<TslVec3Tag> {
    return s3("zyx");
  },
  get xyzw(): TslExpr<"vec4"> {
    return s4("xyzw");
  },
  get xyww(): TslExpr<"vec4"> {
    return s4("xyww");
  },
  get rgb(): TslExpr<TslVec3Tag> {
    return s3("rgb");
  },
  get rgba(): TslExpr<"vec4"> {
    return s4("rgba");
  },
});

export const collectSwizzleDescriptors = (
  expr: Expr<TslTypeTag>,
  wrap: FluentWrap,
): PropertyDescriptorMap => {
  const { s1, s2, s3, s4 } = makeSwizzlers(expr, wrap);
  return {
    ...Object.getOwnPropertyDescriptors(makeScalarSwizzles(s1)),
    ...Object.getOwnPropertyDescriptors(makeVec2Swizzles(s2)),
    ...Object.getOwnPropertyDescriptors(makeVec34Swizzles(s3, s4)),
  };
};
