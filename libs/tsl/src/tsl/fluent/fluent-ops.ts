import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";

import { exprOf } from "#/tsl/ast.ts";
import type { Expr, TslAst, TslBinaryOp, TslTernaryOp, TslUnaryOp } from "#/tsl/ast.ts";
import {
  broadcastBinaryAst,
  broadcastTernaryAst,
  coerceAst,
  coercePairAst,
  splatAst,
} from "#/tsl/coerce.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import { copyAstResource } from "#/tsl/resource-registry.ts";
import { attachExprDeps, hoistExprDependencies } from "#/tsl/scope-state.ts";
import { astTypeOf } from "#/tsl/shared.ts";

import { elementResultTag, swizzleTypeTag } from "./swizzle-tags.ts";

export { astTypeOf } from "#/tsl/shared.ts";

export const buildBinaryExpr = (
  kind: TslBinaryOp,
  left: Expr<TslTypeTag>,
  rhs: TslInput,
): Expr<TslTypeTag> => {
  hoistExprDependencies(left);
  const rightAst = coerceAst(rhs, left.type);
  const spec = broadcastBinaryAst(kind, left.ast, rightAst);
  return attachExprDeps(
    exprOf(spec.type, {
      op: "binary",
      type: spec.type,
      kind,
      left: spec.left,
      right: spec.right,
    }),
    [left, rhs],
  );
};

export const buildUnaryExpr = <TTag extends TslTypeTag>(
  kind: TslUnaryOp,
  arg: Expr<TTag>,
): Expr<TTag> => {
  hoistExprDependencies(arg);
  return attachExprDeps(exprOf(arg.type, { op: "unary", type: arg.type, kind, arg: arg.ast }), [
    arg,
  ]);
};

export const buildTernaryExpr = (
  kind: TslTernaryOp,
  first: TslAst,
  rest: Readonly<{ second: TslAst; third: TslAst; deps?: readonly unknown[] }>,
): Expr<TslTypeTag> => {
  const spec = broadcastTernaryAst(kind, first, rest);
  const built = exprOf(spec.type, {
    op: "ternary",
    type: spec.type,
    kind,
    first: spec.first,
    second: spec.second,
    third: spec.third,
  });
  if (Predicate.isNotUndefined(rest.deps)) {
    return attachExprDeps(built, rest.deps);
  }
  return built;
};

const buildOneOpExpr = <TTag extends TslTypeTag>(
  kind: "sub" | "div",
  arg: Expr<TTag>,
): Expr<TTag> => {
  hoistExprDependencies(arg);
  const oneAst = splatAst(coerceAst(WHOLE, arg.type), arg.type);
  return attachExprDeps(
    exprOf(arg.type, {
      op: "binary",
      type: arg.type,
      kind,
      left: oneAst,
      right: arg.ast,
    }),
    [arg],
  );
};

export const buildOneMinusExpr = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  buildOneOpExpr("sub", arg);

export const buildReciprocalExpr = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  buildOneOpExpr("div", arg);

export const buildSelectExpr = (
  cond: Expr<TslTypeTag>,
  whenTrue: TslInput,
  whenFalse: TslInput,
): Expr<TslTypeTag> => {
  hoistExprDependencies(cond);
  const pair = coercePairAst(whenTrue, whenFalse);
  return attachExprDeps(
    exprOf(pair.common, {
      op: "select",
      type: pair.common,
      cond: cond.ast,
      whenTrue: pair.first,
      whenFalse: pair.second,
    }),
    [cond, whenTrue, whenFalse],
  );
};

const normalizeMat4Dir = (matAst: TslAst, dirAst: TslAst): Expr<"vec3"> => {
  const dir4: TslAst = {
    op: "construct",
    type: "vec4",
    parts: [dirAst, coerceAst(NOTHING, "float")],
  };
  const mul4: TslAst = { op: "binary", type: "vec4", kind: "mul", left: matAst, right: dir4 };
  const xyz: TslAst = { op: "swizzle", type: "vec3", target: mul4, mask: "xyz" };
  return exprOf("vec3", { op: "unary", type: "vec3", kind: "normalize", arg: xyz });
};

const resolveMatAndDir = (
  receiver: Expr<TslTypeTag>,
  otherAst: TslAst,
): Readonly<{ matAst: TslAst; dirAst: TslAst }> => {
  if (receiver.type === "mat4" || receiver.type === "mat3") {
    return { matAst: receiver.ast, dirAst: otherAst };
  }
  return { matAst: otherAst, dirAst: receiver.ast };
};

export const buildTransformDirectionExpr = (
  receiver: Expr<TslTypeTag>,
  other: TslInput,
): Expr<"vec3"> => {
  hoistExprDependencies(receiver);
  const { matAst, dirAst } = resolveMatAndDir(receiver, coerceAst(other));
  if (astTypeOf(matAst) === "mat3") {
    const mul3: TslAst = { op: "binary", type: "vec3", kind: "mul", left: matAst, right: dirAst };
    return attachExprDeps(
      exprOf("vec3", { op: "unary", type: "vec3", kind: "normalize", arg: mul3 }),
      [receiver, other],
    );
  }
  return attachExprDeps(normalizeMat4Dir(matAst, dirAst), [receiver, other]);
};

export const buildElementExpr = (receiver: Expr<TslTypeTag>, idx: TslInput): Expr<TslTypeTag> => {
  hoistExprDependencies(receiver);
  const outType = elementResultTag(receiver.type);
  const idxAst = coerceAst(idx, "int");
  return attachExprDeps(
    exprOf(outType, { op: "index", type: outType, target: receiver.ast, index: idxAst }),
    [receiver, idx],
  );
};

export const buildSwizzleExpr = (target: Expr<TslTypeTag>, mask: string): Expr<TslTypeTag> => {
  hoistExprDependencies(target);
  const outType = swizzleTypeTag(target.type, mask);
  return attachExprDeps(
    exprOf(outType, { op: "swizzle", type: outType, target: target.ast, mask }),
    [target],
  );
};

const textureNameOf = (ast: TslAst): string => {
  if ("name" in ast) {
    return ast.name;
  }
  return "tex";
};

const textureUvOf = (ast: TslAst): TslAst => {
  if ("uv" in ast) {
    return ast.uv;
  }
  if ("dir" in ast) {
    return ast.dir;
  }
  return { op: "builtin", type: "vec2", name: "uv" };
};

export const cubeDirection = (dir: TslAst, isMirrored: boolean): TslAst => {
  if (!isMirrored) {
    return dir;
  }
  const flip: TslAst = { op: "literal", type: "vec3", values: [FLIPPED, WHOLE, WHOLE] };
  return { op: "binary", type: "vec3", kind: "mul", left: dir, right: flip };
};

const sampledFrom = <TTag extends TslTypeTag>(
  sampled: Expr<TTag>,
  deps: readonly [Expr<TslTypeTag>, ...(readonly TslInput[])],
): Expr<TTag> => {
  const [receiver] = deps;
  copyAstResource(receiver.ast, sampled.ast);
  return attachExprDeps(sampled, deps);
};

export const buildSampleExpr = (receiver: Expr<TslTypeTag>, uv: TslInput): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  const { ast } = receiver;
  if (ast.op === "texture-cube") {
    const dir = cubeDirection(coerceAst(uv, "vec3"), ast.isMirrored === true);
    return sampledFrom(exprOf("vec4", { ...ast, dir }), [receiver, uv]);
  }
  return sampledFrom(
    exprOf("vec4", { op: "texture", name: textureNameOf(ast), uv: coerceAst(uv, "vec2") }),
    [receiver, uv],
  );
};

export const buildLoadExpr = (
  receiver: Expr<TslTypeTag>,
  coord: TslInput,
  lod?: TslInput,
): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  const name = textureNameOf(receiver.ast);
  const coordAst = coerceAst(coord, "ivec2");
  if (Predicate.isNotUndefined(lod)) {
    return sampledFrom(
      exprOf("vec4", {
        op: "texture-load",
        name,
        coord: coordAst,
        lod: coerceAst(lod, "int"),
      }),
      [receiver, coord, lod],
    );
  }
  return sampledFrom(exprOf("vec4", { op: "texture-load", name, coord: coordAst }), [
    receiver,
    coord,
  ]);
};

export const buildLevelExpr = (receiver: Expr<TslTypeTag>, lod: TslInput): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  const lodAst = coerceAst(lod, "float");
  const { ast } = receiver;
  if (
    ast.op === "texture-array" ||
    ast.op === "texture-cube" ||
    ast.op === "texture-volume" ||
    ast.op === "texture-level"
  ) {
    return sampledFrom(exprOf("vec4", { ...ast, lod: lodAst }), [receiver, lod]);
  }
  return sampledFrom(
    exprOf("vec4", {
      op: "texture-level",
      name: textureNameOf(ast),
      uv: textureUvOf(ast),
      lod: lodAst,
    }),
    [receiver, lod],
  );
};

export const buildGradExpr = (
  receiver: Expr<TslTypeTag>,
  ddx: TslInput,
  ddy: TslInput,
): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  return sampledFrom(
    exprOf("vec4", {
      op: "texture-grad",
      name: textureNameOf(receiver.ast),
      uv: textureUvOf(receiver.ast),
      ddx: coerceAst(ddx, "vec2"),
      ddy: coerceAst(ddy, "vec2"),
    }),
    [receiver, ddx, ddy],
  );
};

export const buildGatherExpr = (receiver: Expr<TslTypeTag>, component: number): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  const compIdx = Math.max(NOTHING, Math.trunc(component));
  return sampledFrom(
    exprOf("vec4", {
      op: "texture-gather",
      name: textureNameOf(receiver.ast),
      uv: textureUvOf(receiver.ast),
      component: compIdx,
    }),
    [receiver],
  );
};

export const buildDepthExpr = (receiver: Expr<TslTypeTag>, layer: TslInput): Expr<"vec4"> => {
  hoistExprDependencies(receiver);
  const { ast } = receiver;
  const layerAst = coerceAst(layer, "int");
  if (ast.op === "texture-level") {
    return sampledFrom(
      exprOf("vec4", {
        op: "texture-array",
        name: ast.name,
        uv: ast.uv,
        layer: layerAst,
        lod: ast.lod,
      }),
      [receiver, layer],
    );
  }
  return sampledFrom(
    exprOf("vec4", {
      op: "texture-array",
      name: textureNameOf(ast),
      uv: textureUvOf(ast),
      layer: layerAst,
    }),
    [receiver, layer],
  );
};

export const buildCompareExpr = (receiver: Expr<TslTypeTag>, refDepth: TslInput): Expr<"float"> => {
  hoistExprDependencies(receiver);
  const { ast } = receiver;
  return sampledFrom(
    exprOf("float", {
      op: "texture-compare",
      name: textureNameOf(ast),
      uv: textureUvOf(ast),
      ref: coerceAst(refDepth, "float"),
      isCube: ast.op === "texture-cube",
      isStored: ast.op === "texture-cube" && ast.isStored === true,
    }),
    [receiver, refDepth],
  );
};
