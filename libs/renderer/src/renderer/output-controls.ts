import { Effect, Option } from "effect";

import type { RendererRuntimeState } from "./frame-state/index.ts";
import type { GpuRendererService } from "./scene-input/index.ts";

export const makeOutputControls = ({
  outputs,
}: Pick<RendererRuntimeState, "outputs">): Pick<GpuRendererService, "getMrt" | "setMrt"> => ({
  getMrt: Effect.sync(() => outputs.current()),
  setMrt: (mrt) =>
    Effect.sync(() => {
      outputs.use(Option.fromNullishOr(mrt));
    }),
});
