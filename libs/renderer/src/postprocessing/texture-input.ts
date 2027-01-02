import { WHOLE } from "@effect-three/numbers";
import { tslExpr, tslVec4 } from "@effect-three/tsl/tsl";
import type { tslTexture, tslUniform, tslVec2 } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

export type TslVec2Expr = ReturnType<typeof tslVec2>;

export type TslVec4Expr = ReturnType<typeof tslVec4>;

export type TslTexHandle = ReturnType<typeof tslTexture>;

export type TslFloatUniform = ReturnType<typeof tslUniform<number>>;

/** @hime5 effect-three.post.texture-input.color-tag */
type ColorTag = "vec4" | "vec3" | "float";

type TypedExpr<TTag extends ColorTag> = Readonly<{
  type: TTag;
  ast: TslVec4Expr["ast"];
}>;

const isTslTexHandle = Predicate.compose(
  Predicate.isObject,
  (val): val is TslTexHandle & typeof val =>
    "textureName" in val &&
    Predicate.isString(val["textureName"]) &&
    "sample" in val &&
    Predicate.isFunction(val["sample"]),
);

const isTexNodeProvider = Predicate.compose(
  Predicate.isObject,
  (val): val is Readonly<{ getTextureNode: () => unknown }> & typeof val =>
    "getTextureNode" in val && Predicate.isFunction(val["getTextureNode"]),
);

export const resolveSampleableTexture = (input: unknown): Option.Option<TslTexHandle> => {
  if (isTslTexHandle(input)) {
    return Option.some(input);
  }
  if (isTexNodeProvider(input)) {
    const provided = input.getTextureNode();
    if (isTslTexHandle(provided)) {
      return Option.some(provided);
    }
  }
  return Option.none();
};

const isTypedExpr = <TTag extends ColorTag>(val: object, tag: TTag): val is TypedExpr<TTag> =>
  "type" in val &&
  val.type === tag &&
  "ast" in val &&
  Predicate.isObjectKeyword(val.ast) &&
  "op" in val.ast;

export const resolveVec4TslExpr = (input: unknown): TslVec4Expr => {
  if (!Predicate.isObjectKeyword(input)) {
    return tslVec4(WHOLE, WHOLE, WHOLE, WHOLE);
  }
  if (isTypedExpr(input, "vec4")) {
    return tslExpr(input);
  }
  if (isTypedExpr(input, "vec3")) {
    return tslVec4(input, WHOLE);
  }
  if (isTypedExpr(input, "float")) {
    return tslVec4(input, input, input, WHOLE);
  }
  return tslVec4(WHOLE, WHOLE, WHOLE, WHOLE);
};
