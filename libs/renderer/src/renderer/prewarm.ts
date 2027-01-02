import { NOTHING, NO_ITEMS } from "@effect-three/numbers";
import { Effect, Function as EffFunction } from "effect";

/** @hime5 effect-three.renderer.prewarm.queued-draw */
interface QueuedAheadDraw {
  readonly draw: (drawn: boolean) => Effect.Effect<void>;
  readonly sweep: () => Effect.Effect<void>;
}

/** @hime5 effect-three.renderer.prewarm.controller */
export interface PrewarmController {
  readonly isPrewarming: () => boolean;
  readonly isPending: (key: string) => boolean;
  readonly registerPending: (key: string, pending: Effect.Effect<void>) => void;
  readonly awaitAll: Effect.Effect<void>;
  readonly sketchPipelines: (
    draw: () => Effect.Effect<void>,
    advanceFrame: () => Effect.Effect<number>,
  ) => Effect.Effect<void>;
  readonly drawAhead: (
    draw: (drawn: boolean) => Effect.Effect<void>,
    sweep?: () => Effect.Effect<void>,
  ) => Effect.Effect<void>;
  readonly finishDraws: (advanceFrame: () => Effect.Effect<number>) => Effect.Effect<void>;
}

const runQueued = Effect.fn(function* runQueued(queued: readonly QueuedAheadDraw[]) {
  for (const { draw, sweep } of queued) {
    yield* draw(true);
    yield* sweep();
  }
});

class PrewarmQueue implements PrewarmController {
  #prewarming = false;
  readonly #pending = new Map<string, Effect.Effect<void>>();
  readonly #queued: QueuedAheadDraw[] = [];
  public readonly awaitAll: Effect.Effect<void>;

  public constructor() {
    this.awaitAll = Effect.suspend(() => {
      const entries = [...this.#pending.entries()];
      if (entries.length === NO_ITEMS) {
        return Effect.void;
      }
      return Effect.forEach(
        entries,
        ([key, task]) =>
          task.pipe(
            Effect.ensuring(
              Effect.sync(() => {
                this.#pending.delete(key);
              }),
            ),
          ),
        { concurrency: "unbounded" },
      ).pipe(Effect.asVoid);
    });
  }

  public isPrewarming(): boolean {
    return this.#prewarming;
  }

  public isPending(key: string): boolean {
    return this.#pending.has(key);
  }

  public registerPending(key: string, pending: Effect.Effect<void>): void {
    if (this.#pending.has(key)) {
      return;
    }
    this.#pending.set(key, pending);
  }

  #whilePrewarming(draw: Effect.Effect<void>): Effect.Effect<void> {
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        this.#prewarming = true;
      }),
      () => draw,
      () =>
        Effect.sync(() => {
          this.#prewarming = false;
        }),
    );
  }

  public sketchPipelines(
    draw: () => Effect.Effect<void>,
    advanceFrame: () => Effect.Effect<number>,
  ): Effect.Effect<void> {
    return this.#whilePrewarming(Effect.suspend(draw)).pipe(
      Effect.andThen(this.awaitAll),
      Effect.andThen(Effect.suspend(advanceFrame)),
      Effect.asVoid,
    );
  }

  public drawAhead(
    draw: (drawn: boolean) => Effect.Effect<void>,
    sweep: () => Effect.Effect<void> = EffFunction.constant(Effect.void),
  ): Effect.Effect<void> {
    return this.#whilePrewarming(Effect.suspend(() => draw(false))).pipe(
      Effect.andThen(
        Effect.sync(() => {
          this.#queued.push({ draw, sweep });
        }),
      ),
    );
  }

  public finishDraws(advanceFrame: () => Effect.Effect<number>): Effect.Effect<void> {
    return this.awaitAll.pipe(
      Effect.andThen(Effect.suspend(advanceFrame)),
      Effect.andThen(Effect.sync(() => this.#queued.splice(NOTHING))),
      Effect.flatMap(runQueued),
    );
  }
}

export const createPrewarmController = (): PrewarmController => new PrewarmQueue();
