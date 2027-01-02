import type { Expr, TslAst, TslBinding, TslStatement } from "#/tsl/ast.ts";
import type { TslComputeNode, TslObjectUpdateCallback, TslRenderGroup } from "#/tsl/build-types.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import type { TslNumericScalarTag, TslTypeTag } from "#/tsl/contract.ts";
import type { VaryingInterpolation } from "#/tsl/resource-registry.ts";

export type TslVec2Tag = Extract<TslTypeTag, "vec2" | "ivec2" | "uvec2">;

export type TslVec3Tag = Extract<TslTypeTag, "vec3" | "uvec3">;

/** @hime5 effect-three.tsl.fluent-types.swizzles */
export interface TslSwizzles {
  readonly x: TslExpr<TslNumericScalarTag>;
  readonly y: TslExpr<TslNumericScalarTag>;
  readonly zz: TslExpr<TslNumericScalarTag>;
  readonly ww: TslExpr<TslNumericScalarTag>;
  readonly red: TslExpr<TslNumericScalarTag>;
  readonly green: TslExpr<TslNumericScalarTag>;
  readonly blue: TslExpr<TslNumericScalarTag>;
  readonly alpha: TslExpr<TslNumericScalarTag>;
  readonly xx: TslExpr<TslVec2Tag>;
  readonly xy: TslExpr<TslVec2Tag>;
  readonly xz: TslExpr<TslVec2Tag>;
  readonly xw: TslExpr<TslVec2Tag>;
  readonly yx: TslExpr<TslVec2Tag>;
  readonly yy: TslExpr<TslVec2Tag>;
  readonly yz: TslExpr<TslVec2Tag>;
  readonly yw: TslExpr<TslVec2Tag>;
  readonly zx: TslExpr<TslVec2Tag>;
  readonly zy: TslExpr<TslVec2Tag>;
  readonly zw: TslExpr<TslVec2Tag>;
  readonly xyz: TslExpr<TslVec3Tag>;
  readonly xyw: TslExpr<TslVec3Tag>;
  readonly xzy: TslExpr<TslVec3Tag>;
  readonly yzx: TslExpr<TslVec3Tag>;
  readonly zyx: TslExpr<TslVec3Tag>;
  readonly xyzw: TslExpr<"vec4">;
  readonly xyww: TslExpr<"vec4">;
  readonly rg: TslExpr<TslVec2Tag>;
  readonly rgb: TslExpr<TslVec3Tag>;
  readonly rgba: TslExpr<"vec4">;
  readonly swizzle: (mask: string) => TslExpr<TslTypeTag>;
}

export interface TslMathMethods<TTag extends TslTypeTag> {
  readonly add: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly sub: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly mul: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly div: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly mod: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly pow: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly min: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly max: (rhs: TslInput) => TslExpr<TslTypeTag>;
  readonly clamp: (low: TslInput, high: TslInput) => TslExpr<TTag>;
  readonly mix: (first: TslInput, second: TslInput) => TslExpr<TslTypeTag>;
  readonly step: (edge: TslInput) => TslExpr<TTag>;
  readonly smoothstep: (edge0: TslInput, edge1: TslInput) => TslExpr<TTag>;
  readonly abs: () => TslExpr<TTag>;
  readonly negate: () => TslExpr<TTag>;
  readonly oneMinus: () => TslExpr<TTag>;
  readonly reciprocal: () => TslExpr<TTag>;
  readonly sqrt: () => TslExpr<TTag>;
  readonly inverseSqrt: () => TslExpr<TTag>;
  readonly sin: () => TslExpr<TTag>;
  readonly cos: () => TslExpr<TTag>;
  readonly atan: (xVal?: TslInput) => TslExpr<TTag>;
  readonly acos: () => TslExpr<TTag>;
  readonly tanh: () => TslExpr<TTag>;
  readonly exp: () => TslExpr<TTag>;
  readonly exp2: () => TslExpr<TTag>;
  readonly log2: () => TslExpr<TTag>;
  readonly floor: () => TslExpr<TTag>;
  readonly fract: () => TslExpr<TTag>;
  readonly sign: () => TslExpr<TTag>;
  readonly reflect: (normal: TslInput) => TslExpr<TTag>;
  readonly refract: (normal: TslInput, eta: TslInput) => TslExpr<TTag>;
  readonly distance: (other: TslInput) => TslExpr<"float">;
  readonly transformDirection: (other: TslInput) => TslExpr<"vec3">;
  readonly dot: (other: TslInput) => TslExpr<"float">;
  readonly cross: (other: TslInput) => TslExpr<"vec3">;
  readonly normalize: () => TslExpr<TTag>;
  readonly length: () => TslExpr<"float">;
}

export interface TslLogicAndStateMethods<TTag extends TslTypeTag> {
  readonly equal: (rhs: TslInput) => TslExpr<"bool">;
  readonly notEqual: (rhs: TslInput) => TslExpr<"bool">;
  readonly lessThan: (rhs: TslInput) => TslExpr<"bool">;
  readonly lessThanEqual: (rhs: TslInput) => TslExpr<"bool">;
  readonly greaterThan: (rhs: TslInput) => TslExpr<"bool">;
  readonly greaterThanEqual: (rhs: TslInput) => TslExpr<"bool">;
  readonly and: (rhs: TslInput) => TslExpr<"bool">;
  readonly or: (rhs: TslInput) => TslExpr<"bool">;
  readonly not: () => TslExpr<"bool">;
  readonly select: (whenTrue: TslInput, whenFalse: TslInput) => TslExpr<TslTypeTag>;
  readonly bitAnd: (rhs: TslInput) => TslExpr<TTag>;
  readonly bitOr: (rhs: TslInput) => TslExpr<TTag>;
  readonly bitXor: (rhs: TslInput) => TslExpr<TTag>;
  readonly shiftRight: (bits: TslInput) => TslExpr<TTag>;
  readonly shiftLeft: (bits: TslInput) => TslExpr<TTag>;
  readonly toVar: (name?: string) => TslExpr<TTag>;
  readonly toConst: (name?: string) => TslExpr<TTag>;
  readonly toStack: (name?: string) => TslExpr<TTag>;
  readonly assign: (value: TslInput) => TslExpr<TTag>;
  readonly addAssign: (value: TslInput) => TslExpr<TTag>;
  readonly subAssign: (value: TslInput) => TslExpr<TTag>;
  readonly mulAssign: (value: TslInput) => TslExpr<TTag>;
  readonly element: (idx: TslInput) => TslExpr<TslTypeTag>;
  readonly sample: (uv: TslInput) => TslExpr<"vec4">;
  readonly load: (coord: TslInput, lod?: TslInput) => TslExpr<"vec4">;
  readonly level: (lod: TslInput) => TslExpr<"vec4">;
  readonly grad: (ddx: TslInput, ddy: TslInput) => TslExpr<"vec4">;
  readonly gather: (component: number) => TslExpr<"vec4">;
  readonly depth: (layer: TslInput) => TslExpr<"vec4">;
  readonly compare: (refDepth: TslInput) => TslExpr<"float">;
  readonly setGroup: (group: TslRenderGroup) => TslExpr<TTag>;
  readonly compute: (
    dispatchSize: readonly [number, number, number],
    workgroupSize?: readonly [number, number, number],
  ) => TslComputeNode;
}

export interface TslExpr<TTag extends TslTypeTag>
  extends Expr<TTag>, TslSwizzles, TslMathMethods<TTag>, TslLogicAndStateMethods<TTag> {
  readonly statements?: readonly TslStatement[];
  readonly onObjectUpdates?: readonly TslObjectUpdateCallback[];
  readonly group?: TslRenderGroup;
}

export interface TslUniformHandle<TTag extends TslTypeTag, TVal> extends TslExpr<TTag> {
  readonly name: string;
  value: TVal;
  group?: TslRenderGroup;
  readonly setGroup: (group: TslRenderGroup) => TslUniformHandle<TTag, TVal>;
  readonly toBinding: (bindingIndex: number) => TslBinding;
}

export interface TslUniformArrayHandle<TTag extends TslTypeTag, TVal> {
  readonly kind: "uniform-array";
  readonly name: string;
  readonly type: TTag;
  readonly ast: TslAst;
  readonly length: number;
  values: readonly TVal[];
  readonly element: (idx: TslInput) => TslExpr<TTag>;
  readonly toBinding: (bindingIndex: number) => TslBinding;
}

export interface TslVaryingHandle<TTag extends TslTypeTag> extends TslExpr<TTag> {
  readonly name: string;
  readonly source: TslAst;
  readonly setInterpolation: (
    kind: VaryingInterpolation["kind"],
    sampling?: VaryingInterpolation["sampling"],
  ) => TslVaryingHandle<TTag>;
}

/** @hime5 effect-three.tsl.fluent-types.texture-handle */
export interface TslTextureHandle extends TslExpr<"vec4"> {
  readonly textureName: string;
  value: unknown;
  readonly toBinding: (bindingIndex: number) => TslBinding;
}

/** @hime5 effect-three.tsl.fluent-types.storage-texture-handle */
export interface TslStorageTextureHandle {
  readonly kind: "storage-texture";
  readonly isStorage: true;
  readonly textureName: string;
  readonly format: string;
  value: unknown;
  readonly size: () => TslExpr<"uvec2">;
  readonly store: (coord: TslInput, val: TslInput) => TslStatement;
  readonly toBinding: (bindingIndex: number) => TslBinding;
}

/** @hime5 effect-three.tsl.fluent-types.sample-handle */
export interface TslSampleHandle {
  readonly kind: "sample";
  readonly sample: (uv: TslInput) => TslExpr<TslTypeTag>;
}

/** @hime5 effect-three.types.blending-mode */
type BlendingMode = "none" | "normal" | "additive" | "subtractive" | "multiply" | "custom";

/** @hime5 effect-three.types.blend-equation-mode */
type BlendEquationMode = "add" | "subtract" | "reverse-subtract" | "min" | "max";

/** @hime5 effect-three.types.blend-factor-mode */
type BlendFactorMode =
  | "zero"
  | "one"
  | "src-color"
  | "one-minus-src-color"
  | "src-alpha"
  | "one-minus-src-alpha"
  | "dst-alpha"
  | "one-minus-dst-alpha"
  | "dst-color"
  | "one-minus-dst-color"
  | "src-alpha-saturate"
  | "constant-color"
  | "one-minus-constant-color"
  | "constant-alpha"
  | "one-minus-constant-alpha";

/** @hime5 effect-three.tsl.fluent-types.blend-mode */
export interface TslBlendMode {
  readonly blending: BlendingMode;
  readonly blendSrc: BlendFactorMode;
  readonly blendDst: BlendFactorMode;
  readonly blendEquation: BlendEquationMode;
  readonly blendSrcAlpha: BlendFactorMode;
  readonly blendDstAlpha: BlendFactorMode;
  readonly blendEquationAlpha: BlendEquationMode;
  readonly premultipliedAlpha: boolean;
}

/** @hime5 effect-three.tsl.fluent-types.output-blend */
type OutputBlend = "material" | Exclude<BlendingMode, "custom"> | TslBlendMode;

/** @hime5 effect-three.tsl.fluent-types.mrt-handle */
export interface TslMrtHandle {
  readonly kind: "mrt";
  readonly attachments: Readonly<Record<string, TslExpr<TslTypeTag>>>;
  readonly blendModes: Readonly<Record<string, OutputBlend>>;
  readonly clearColors: Readonly<Record<string, readonly [number, number, number, number]>>;
  readonly setBlendMode: (name: string, mode: OutputBlend) => TslMrtHandle;
  readonly setClearColor: (
    name: string,
    color: Readonly<{ red: number; green: number; blue: number }>,
    alpha?: number,
  ) => TslMrtHandle;
  readonly has: (name: string) => boolean;
  readonly get: (name: string) => TslExpr<TslTypeTag> | undefined;
  readonly merge: (other: TslMrtHandle) => TslMrtHandle;
}

/** @hime5 effect-three.tsl.fluent-types.if-handle */
export interface TslIfHandle {
  readonly Else: (elseBody: () => void) => TslIfHandle;
  readonly ElseIf: (cond: TslInput, thenBody: () => void) => TslIfHandle;
}

/** @hime5 effect-three.tsl.fluent-types.vec3-expr */
export type Vec3Expr = TslExpr<"vec3">;

/** @hime5 effect-three.tsl.fluent-types.vec4-expr */
export type Vec4Expr = TslExpr<"vec4">;
