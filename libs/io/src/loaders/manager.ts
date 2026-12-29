import { ONE, ZERO } from "@effect-three/core/numbers";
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

export const createLoadingManager = (baseUrl = ""): Effect.Effect<LoadingManager> =>
  Effect.gen(function* initManager() {
    const stateRef = yield* Ref.make<LoadingManagerState>({
      started: ZERO,
      loaded: ZERO,
      failed: ZERO,
      lastUrl: baseUrl,
    });
    const itemStart = (url: string): Effect.Effect<LoadingManagerState> =>
      Ref.updateAndGet(stateRef, (prev) => ({
        ...prev,
        started: prev.started + ONE,
        lastUrl: `${baseUrl}${url}`,
      }));
    const itemEnd = (url: string): Effect.Effect<LoadingManagerState> =>
      Ref.updateAndGet(stateRef, (prev) => ({
        ...prev,
        loaded: prev.loaded + ONE,
        lastUrl: `${baseUrl}${url}`,
      }));
    const itemError = (url: string): Effect.Effect<LoadingManagerState> =>
      Ref.updateAndGet(stateRef, (prev) => ({
        ...prev,
        failed: prev.failed + ONE,
        lastUrl: `${baseUrl}${url}`,
      }));
    const progress = Ref.get(stateRef).pipe(
      Effect.map((state) => {
        if (state.started <= ZERO) {
          return ONE;
        }
        return (state.loaded + state.failed) / state.started;
      }),
    );
    return { itemStart, itemEnd, itemError, progress, getState: Ref.get(stateRef) };
  });
