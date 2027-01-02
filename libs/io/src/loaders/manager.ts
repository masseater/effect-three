import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Effect, Ref } from "effect";

/** @hime5 effect-three.io.loaders.manager-state */
export interface LoadingManagerState {
  readonly started: number;
  readonly loaded: number;
  readonly failed: number;
  readonly lastUrl: string;
}

/** @hime5 effect-three.io.loaders.manager */
export interface LoadingManager {
  readonly itemStart: (url: string) => Effect.Effect<LoadingManagerState>;
  readonly itemEnd: (url: string) => Effect.Effect<LoadingManagerState>;
  readonly itemError: (url: string) => Effect.Effect<LoadingManagerState>;
  readonly progress: Effect.Effect<number>;
  readonly getState: Effect.Effect<LoadingManagerState>;
}

const managerFor = Effect.fn(function* managerFor(
  baseUrl: string,
): Effect.fn.Return<LoadingManager> {
  const stateRef = yield* Ref.make<LoadingManagerState>({
    started: 0,
    loaded: 0,
    failed: 0,
    lastUrl: baseUrl,
  });
  const itemStart = (url: string): Effect.Effect<LoadingManagerState> =>
    Ref.updateAndGet(stateRef, (prev) => ({
      ...prev,
      started: prev.started + STEP,
      lastUrl: `${baseUrl}${url}`,
    }));
  const itemEnd = (url: string): Effect.Effect<LoadingManagerState> =>
    Ref.updateAndGet(stateRef, (prev) => ({
      ...prev,
      loaded: prev.loaded + STEP,
      lastUrl: `${baseUrl}${url}`,
    }));
  const itemError = (url: string): Effect.Effect<LoadingManagerState> =>
    Ref.updateAndGet(stateRef, (prev) => ({
      ...prev,
      failed: prev.failed + STEP,
      lastUrl: `${baseUrl}${url}`,
    }));
  const progress = Ref.get(stateRef).pipe(
    Effect.map((state) => {
      if (state.started <= NOTHING) {
        return WHOLE;
      }
      return (state.loaded + state.failed) / state.started;
    }),
  );
  return { itemStart, itemEnd, itemError, progress, getState: Ref.get(stateRef) };
});

export const createLoadingManager = (baseUrl = ""): Effect.Effect<LoadingManager> =>
  managerFor(baseUrl);
