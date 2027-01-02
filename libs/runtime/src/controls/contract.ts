import type { quatIdentity } from "@effect-three/math/math";

export type Quat = ReturnType<typeof quatIdentity>;

/** @hime5 effect-three.runtime.types.gizmo-mode */
export type TransformGizmoMode = "translate" | "rotate" | "scale";

/** @hime5 effect-three.runtime.types.gizmo-axis */
export type TransformGizmoAxis = "x" | "y" | "zz" | "xyz";
