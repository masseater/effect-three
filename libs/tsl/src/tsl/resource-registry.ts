import { Option, Predicate } from "effect";

import type { TslAst, TslBuiltinName, TslStatement } from "./ast.ts";
import { builtinTargetName } from "./builtin-target.ts";
import type { TslTypeTag } from "./contract.ts";

/** @hime5 effect-three.tsl.resources.varying-interpolation */
export interface VaryingInterpolation {
  readonly kind: "perspective" | "linear" | "flat";
  readonly sampling?: "normal" | "centroid" | "sample" | "first" | "either" | undefined;
}

/** @hime5 effect-three.tsl.resources.tex-kind */
export type TslTextureResourceKind = "texture" | "cube";

/** @hime5 effect-three.tsl.resources.meta */
export type TslResourceMeta =
  | Readonly<{
      kind: "uniform";
      name: string;
      type: TslTypeTag;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: "uniform-array";
      name: string;
      type: TslTypeTag;
      readLength: () => number;
      readValue: () => unknown;
    }>
  | Readonly<{
      kind: TslTextureResourceKind;
      name: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "storage";
      name: string;
      format: string;
      getTexture: () => unknown;
    }>
  | Readonly<{
      kind: "varying";
      name: string;
      type: TslTypeTag;
      source: TslAst;
      interpolation: Option.Option<VaryingInterpolation>;
    }>
  | Readonly<{
      kind: "light";
      name: string;
      light: unknown;
    }>;

/** @hime5 effect-three.tsl.resources.ast-registry */
const AST_RESOURCE_MAP = new WeakMap<object, TslResourceMeta>();

export const registerAstResource = <TNode extends object>(
  node: TNode,
  meta: TslResourceMeta,
): TNode => {
  AST_RESOURCE_MAP.set(node, meta);
  return node;
};

export const lookupTslResource = (node: object): Option.Option<TslResourceMeta> =>
  Option.fromUndefinedOr(AST_RESOURCE_MAP.get(node));

export const copyAstResource = <TNode extends TslAst | TslStatement>(
  from: TslAst | TslStatement,
  to: TNode,
): TNode =>
  Option.match(lookupTslResource(from), {
    onNone: () => to,
    onSome: (meta) => registerAstResource(to, meta),
  });

export const registerLightBuiltin = <TNode extends object>(
  node: TNode,
  builtin: TslBuiltinName,
  spec: Readonly<{ key: string; light: unknown }>,
): TNode => {
  if (spec.key === "" || !Predicate.isObject(spec.light)) {
    return node;
  }
  return registerAstResource(node, {
    kind: "light",
    name: builtinTargetName(builtin, spec.key),
    light: spec.light,
  });
};
