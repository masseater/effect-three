/** @hime5 effect-three.types.before-draw-hook */
export type BeforeDrawHook = (context: MaterialDrawContext) => void;

/** @hime5 effect-three.types.material-side */
export type MaterialSide = "front" | "back" | "double";

/** @hime5 effect-three.types.blending-mode */
export type BlendingMode = "none" | "normal" | "additive" | "subtractive" | "multiply" | "custom";

/** @hime5 effect-three.types.blend-equation-mode */
export type BlendEquationMode = "add" | "subtract" | "reverse-subtract" | "min" | "max";

/** @hime5 effect-three.types.blend-factor-mode */
export type BlendFactorMode =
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

/** @hime5 effect-three.types.material-kind */
export type MaterialKind =
  | "basic"
  | "lambert"
  | "phong"
  | "toon"
  | "normal"
  | "depth"
  | "matcap"
  | "shadow"
  | "sprite"
  | "points"
  | "line-basic"
  | "line-dashed"
  | "standard"
  | "physical"
  | "shader"
  | "raw-shader"
  | "node";

/** @hime5 effect-three.types.material-draw-context */
export interface MaterialDrawContext {
  readonly frameId: number;
  readonly object?: unknown;
}
