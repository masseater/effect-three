import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  tslBool,
  tslExpr,
  tslFloat,
  tslFn,
  tslInline,
  tslVarying,
  tslVec3,
  tslVec4,
  varRefNode,
} from "@effect-three/tsl/tsl";
import type { tslMix } from "@effect-three/tsl/tsl";
import { Option, Predicate, String as EffString } from "effect";

import type { TslHookInput } from "#/types.ts";

import { compileHookInput, readHookExpr } from "./material-tsl-hooks.ts";
import type { ShaderDialect } from "./material-tsl-hooks.ts";
import { SURFACE_INPUTS, VERTEX_INPUTS, inputIdent } from "./stage-inputs.ts";

export type SurfaceNode = ReturnType<typeof tslMix>;

export type NodeInput = Parameters<typeof tslMix>[0];

type NodeTag = SurfaceNode["type"];

type SurfaceInputName = keyof typeof SURFACE_INPUTS;

export const namedNode = (type: NodeTag, name: string): SurfaceNode =>
  tslExpr(varRefNode(type, name));

export const surfaceInput = (name: SurfaceInputName): SurfaceNode =>
  namedNode(SURFACE_INPUTS[name].type, inputIdent(name));

export const vertexInput = (name: keyof typeof VERTEX_INPUTS): SurfaceNode =>
  namedNode(VERTEX_INPUTS[name].type, inputIdent(name));

export const rawGeometry = (name: "position" | "normal"): SurfaceNode => {
  const raw = tslVec3(vertexInput(name));
  return tslExpr(tslVarying(raw, `v_raw_${name}`));
};

/** @hime5 effect-three.renderer.surface-nodes.block-state */
const BLOCK = { name: "", locals: ZERO };

export const outAlpha = (): SurfaceNode => namedNode("float", "outAlpha");

export const local = (value: Parameters<typeof tslExpr>[0]): SurfaceNode => {
  const name = `${BLOCK.name}_${String(BLOCK.locals)}`;
  BLOCK.locals += ONE;
  return tslExpr(value).toVar(name);
};

const toFloat = (node: SurfaceNode): SurfaceNode => {
  if (EffString.includes("vec")(node.type)) {
    return node.x;
  }
  return tslFloat(node);
};

const toVec3 = (node: SurfaceNode): SurfaceNode => {
  if (node.type === "vec4") {
    return node.xyz;
  }
  return tslVec3(node);
};

const toVec4 = (node: SurfaceNode): SurfaceNode => {
  if (node.type === "vec3") {
    return tslVec4(node, ONE);
  }
  return tslVec4(node);
};

/** @hime5 effect-three.renderer.surface-nodes.shapers */
const SHAPERS = {
  float: toFloat,
  bool: tslBool,
  vec3: toVec3,
  vec4: toVec4,
} satisfies Partial<Record<NodeTag, (node: SurfaceNode) => SurfaceNode>>;

type HookShape = keyof typeof SHAPERS;

export const shapeNode = (node: SurfaceNode, shape: HookShape): SurfaceNode => {
  if (node.type === shape) {
    return node;
  }
  return SHAPERS[shape](node);
};

export const inlineColorHook = (hook: TslHookInput): SurfaceNode => {
  if (Predicate.isString(hook)) {
    return namedNode("vec3", `(${hook})`);
  }
  return Option.match(readHookExpr(hook), {
    onNone: () => tslVec3(ZERO),
    onSome: tslInline,
  });
};

export const inlineHook = (hook: TslHookInput, shape: HookShape): SurfaceNode => {
  if (Predicate.isString(hook)) {
    return namedNode(shape, `(${hook})`);
  }
  return shapeNode(inlineColorHook(hook), shape);
};

export const emitNodeBlock = (
  dialect: ShaderDialect,
  name: string,
  body: () => void,
): readonly string[] => {
  BLOCK.name = `et_${name}`;
  BLOCK.locals = ZERO;
  const block = tslFn(body)();
  return Option.match(compileHookInput(Option.some(block), dialect), {
    onNone: () => [],
    onSome: (compiled) => compiled.statements,
  });
};
