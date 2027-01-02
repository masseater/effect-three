import type { TslBinding, TslProgram, TslStatement } from "./ast.ts";
import type { TslStage } from "./contract.ts";

/** @hime5 effect-three.tsl.coerce.render-group */
export interface TslRenderGroup {
  readonly kind: "render-group";
  readonly name: string;
}

/** @hime5 effect-three.tsl.coerce.object-update-event */
interface TslObjectUpdateEvent {
  readonly object: unknown;
  readonly frameId: number;
}

/** @hime5 effect-three.tsl.coerce.object-update-callback */
export type TslObjectUpdateCallback = (event: TslObjectUpdateEvent) => void;

/** @hime5 effect-three.tsl.coerce.coord-system */
type TslCoordinateSystem = "webgpu" | "webgl2";

/** @hime5 effect-three.tsl.coerce.build-context */
export interface TslBuildContext {
  readonly coordinateSystem: TslCoordinateSystem;
  readonly stage: TslStage;
  readonly renderer: Readonly<{ readonly coordinateSystem: TslCoordinateSystem }>;
}

/** @hime5 effect-three.tsl.coerce.compute-node */
export interface TslComputeNode {
  readonly kind: "compute";
  readonly statements: readonly TslStatement[];
  readonly workgroupSize: readonly [number, number, number];
  readonly onObjectUpdates: readonly TslObjectUpdateCallback[];
  dispatchSize: [number, number, number];
  disposed: boolean;
  readonly toProgram: (bindings?: readonly TslBinding[]) => TslProgram;
  readonly dispose: () => void;
}

export const defaultBuildContext = (
  coordinateSystem: TslCoordinateSystem = "webgpu",
  stage: TslStage = "fragment",
): TslBuildContext => ({
  coordinateSystem,
  stage,
  renderer: { coordinateSystem },
});
