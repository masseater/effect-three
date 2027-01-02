import { exprOf } from "#/tsl/ast.ts";
import type { Expr, TslBinaryOp, TslVectorTag } from "#/tsl/ast.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import { binNode, unaryNode } from "#/tsl/ops.ts";

const cmpNode = <TTag extends TslTypeTag>(
  kind: TslBinaryOp,
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> =>
  exprOf("bool", { op: "binary", type: "bool", kind, left: left.ast, right: right.ast });

export const eqNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("eq", left, right);

export const neqNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("neq", left, right);

export const ltNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("lt", left, right);

export const lteNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("lte", left, right);

export const gtNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("gt", left, right);

export const gteNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"bool"> => cmpNode("gte", left, right);

export const andNode = (left: Expr<"bool">, right: Expr<"bool">): Expr<"bool"> =>
  binNode("and", left, right);

export const orNode = (left: Expr<"bool">, right: Expr<"bool">): Expr<"bool"> =>
  binNode("or", left, right);

export const notNode = (arg: Expr<"bool">): Expr<"bool"> => unaryNode("not", arg);

export const mat4MulVec4 = (mat: Expr<"mat4">, vec: Expr<"vec4">): Expr<"vec4"> =>
  exprOf("vec4", { op: "binary", type: "vec4", kind: "mul", left: mat.ast, right: vec.ast });

export const mat3MulVec3 = (mat: Expr<"mat3">, vec: Expr<"vec3">): Expr<"vec3"> =>
  exprOf("vec3", { op: "binary", type: "vec3", kind: "mul", left: mat.ast, right: vec.ast });

export const mat4MulMat4 = (left: Expr<"mat4">, right: Expr<"mat4">): Expr<"mat4"> =>
  binNode("mul", left, right);

export const modNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("mod", left, right);

export const stepNode = <TTag extends TslTypeTag>(
  edge: Expr<TTag>,
  value: Expr<TTag>,
): Expr<TTag> => binNode("step", edge, value);

export const expNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("exp", arg);

export const exp2Node = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("exp2", arg);

export const log2Node = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("log2", arg);

export const signNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("sign", arg);

export const atan2Node = <TTag extends TslTypeTag>(y: Expr<TTag>, x: Expr<TTag>): Expr<TTag> =>
  binNode("atan2", y, x);

export const acosNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("acos", arg);

export const tanhNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("tanh", arg);

export const reflectNode = <TTag extends TslVectorTag>(
  incident: Expr<TTag>,
  normal: Expr<TTag>,
): Expr<TTag> => binNode("reflect", incident, normal);

export const refractNode = <TTag extends TslVectorTag>(
  incident: Expr<TTag>,
  normal: Expr<TTag>,
  eta: Expr<"float">,
): Expr<TTag> =>
  exprOf(incident.type, {
    op: "ternary",
    type: incident.type,
    kind: "refract",
    first: incident.ast,
    second: normal.ast,
    third: eta.ast,
  });

export const inverseSqrtNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("inverseSqrt", arg);

export const dpdxNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("dpdx", arg);

export const dpdyNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("dpdy", arg);

export const fwidthNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("fwidth", arg);

export const bitAndNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<TTag> => binNode("bitAnd", left, right);

export const bitOrNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<TTag> => binNode("bitOr", left, right);

export const bitXorNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<TTag> => binNode("bitXor", left, right);

export const shiftRightNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  bits: Expr<TslTypeTag>,
): Expr<TTag> =>
  exprOf(left.type, {
    op: "binary",
    type: left.type,
    kind: "shr",
    left: left.ast,
    right: bits.ast,
  });

export const shiftLeftNode = <TTag extends TslTypeTag>(
  left: Expr<TTag>,
  bits: Expr<TslTypeTag>,
): Expr<TTag> =>
  exprOf(left.type, {
    op: "binary",
    type: left.type,
    kind: "shl",
    left: left.ast,
    right: bits.ast,
  });

export const distanceNode = <TTag extends TslVectorTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"float"> =>
  exprOf("float", {
    op: "binary",
    type: "float",
    kind: "distance",
    left: left.ast,
    right: right.ast,
  });
