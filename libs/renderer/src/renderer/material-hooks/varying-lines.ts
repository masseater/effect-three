import type { lookupTslResource } from "@effect-three/tsl/tsl";
import { Option } from "effect";

/** @hime5 effect-three.renderer.varying-lines.source-kind */
export type VaryingSourceKind = "attribute" | "varying";

type TslResource = Option.Option.Value<ReturnType<typeof lookupTslResource>>;

export type VaryingBlend = Extract<TslResource, { readonly kind: "varying" }>["interpolation"];

/** @hime5 effect-three.renderer.varying-lines.glsl-ref */
interface GlslVaryingRef {
  readonly name: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly sourceKind: VaryingSourceKind;
  readonly glslSourceExpr: string;
  readonly blend: VaryingBlend;
}

type BlendedVarying = Pick<GlslVaryingRef, "blend" | "isInteger">;

/** @hime5 effect-three.renderer.varying-lines.wgsl-sampling */
const WGSL_SAMPLING = {
  normal: "center",
  centroid: "centroid",
  sample: "sample",
  first: "first",
  either: "either",
} as const;

const wgslPlainBlend = (isInteger: boolean): string => {
  if (isInteger) {
    return "@interpolate(flat) ";
  }
  return "";
};

export const wgslBlend = ({ blend, isInteger }: BlendedVarying): string => {
  if (Option.isNone(blend)) {
    return wgslPlainBlend(isInteger);
  }
  const { kind, sampling } = blend.value;
  return Option.fromUndefinedOr(sampling).pipe(
    Option.match({
      onNone: () => `@interpolate(${kind}) `,
      onSome: (spot) => `@interpolate(${kind}, ${WGSL_SAMPLING[spot]}) `,
    }),
  );
};

const isStraight = ({ blend }: BlendedVarying): boolean =>
  Option.exists(blend, ({ kind }) => kind === "linear");

const isFlat = ({ blend, isInteger }: BlendedVarying): boolean =>
  isInteger || Option.exists(blend, ({ kind }) => kind === "flat");

const isCentroid = ({ blend }: BlendedVarying): boolean =>
  Option.exists(blend, ({ sampling }) => sampling === "centroid");

const glslBlend = (item: BlendedVarying): string => {
  if (isFlat(item)) {
    return "flat ";
  }
  if (isCentroid(item)) {
    return "centroid ";
  }
  return "";
};

const glslVaryingName = (item: GlslVaryingRef): string => {
  if (item.sourceKind === "attribute") {
    return `_v_attr_${item.name}`;
  }
  if (isStraight(item)) {
    return `_v_line_${item.name}`;
  }
  return item.name;
};

export const glslVaryingDecls = (
  varyings: readonly GlslVaryingRef[],
  isOutput: boolean,
): readonly string[] => {
  let dir = "in";
  if (isOutput) {
    dir = "out";
  }
  const out: string[] = [
    `${dir} vec3 vWorldPos;`,
    `${dir} vec3 vNormal;`,
    `${dir} vec2 vUv;`,
    `${dir} vec3 vLocalPos;`,
  ];
  for (const item of varyings) {
    out.push(`${glslBlend(item)}${dir} ${item.glslType} ${glslVaryingName(item)};`);
  }
  return out;
};

export const glslVertVaryingAssignLines = (
  varyings: readonly GlslVaryingRef[],
): readonly string[] => {
  const out: string[] = [];
  for (const item of varyings) {
    let source = item.glslSourceExpr;
    if (isStraight(item)) {
      source = `(${source}) * gl_Position.w`;
    }
    out.push(`  ${glslVaryingName(item)} = ${source};`);
  }
  return out;
};

export const glslFragVaryingLocals = (varyings: readonly GlslVaryingRef[]): readonly string[] => {
  const out: string[] = [];
  for (const item of varyings) {
    if (item.sourceKind === "attribute") {
      out.push(`  ${item.glslType} ${item.name} = ${glslVaryingName(item)};`);
    } else if (isStraight(item)) {
      out.push(`  ${item.glslType} ${item.name} = ${glslVaryingName(item)} * gl_FragCoord.w;`);
    }
  }
  return out;
};
