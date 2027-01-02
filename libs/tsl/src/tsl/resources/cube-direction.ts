import { Predicate, String as EffString } from "effect";

import { exprOf } from "#/tsl/ast.ts";
import type { TslBuiltinName } from "#/tsl/ast.ts";
import { tslVec3 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr, Vec3Expr } from "#/tsl/fluent/index.ts";
import { tslExpr } from "#/tsl/fluent/index.ts";
import { tslReflect, tslRefract } from "#/tsl/math-fluent.ts";

import { isTslTexWrapper } from "./texture-uv.ts";

export { cubeDirection } from "#/tsl/fluent/index.ts";
export { isTslTexWrapper, tslTextureUv } from "./texture-uv.ts";
export type { TslTypeTag } from "#/tsl/contract.ts";

const builtin = <TTag extends TslTypeTag>(type: TTag, name: TslBuiltinName): TslExpr<TTag> =>
  tslExpr(exprOf(type, { op: "builtin", type, name }));

const incomingView = (): TslExpr<"vec3"> => builtin("vec3", "positionViewDirection").negate();

const toWorld = (direction: Vec3Expr): Vec3Expr =>
  direction.transformDirection(builtin("mat4", "cameraWorldMatrix"));

export const tslMaterialRefractionRatio = (): TslExpr<"float"> =>
  builtin("float", "materialRefractionRatio");

export const tslReflectView = (): Vec3Expr =>
  tslVec3(tslReflect(incomingView(), builtin("vec3", "normalView")));

export const tslRefractView = (): Vec3Expr =>
  tslVec3(tslRefract(incomingView(), builtin("vec3", "normalView"), tslMaterialRefractionRatio()));

export const tslReflectVector = (): Vec3Expr => toWorld(tslReflectView());

export const tslRefractVector = (): Vec3Expr => toWorld(tslRefractView());

const cubeOwner = (tex: unknown): unknown => {
  if (isTslTexWrapper(tex)) {
    return tex.value;
  }
  return tex;
};

export const isMirroredCube = (tex: unknown): boolean => {
  const owner = cubeOwner(tex);
  return (
    Predicate.isObject(owner) && owner["kind"] === "cube" && owner["isRenderTargetTexture"] !== true
  );
};

export const defaultCubeDirection = (tex: unknown): Vec3Expr => {
  const owner = cubeOwner(tex);
  if (Predicate.isObject(owner)) {
    const { mapping } = owner;
    if (Predicate.isString(mapping) && EffString.endsWith("refraction")(mapping)) {
      return tslRefractVector();
    }
  }
  return tslReflectVector();
};
