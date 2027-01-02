import type { tslBlendMode } from "@effect-three/tsl/tsl";

type BlendMode = ReturnType<typeof tslBlendMode>;

/** @hime5 effect-three.types.before-draw-hook */
export type BeforeDrawHook = (context: MaterialDrawContext) => void;

/** @hime5 effect-three.types.material-side */
export type MaterialSide = "front" | "back" | "double";

export type BlendingMode = BlendMode["blending"];

export type BlendEquationMode = BlendMode["blendEquation"];

export type BlendFactorMode = BlendMode["blendSrc"];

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
