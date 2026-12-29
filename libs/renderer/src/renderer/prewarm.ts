import { ZERO } from "@effect-three/core/numbers";
import { Effect, Predicate } from "effect";

/** @hime5 effect-three.renderer.prewarm.queued-draw */
interface QueuedAheadDraw {
  readonly draw: (drawn: boolean) => Effect.Effect<void>;
  readonly sweep?: () => Effect.Effect<void>;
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

class PrewarmQueue implements PrewarmController {
  #prewarming = false;
  readonly #pending = new Map<string, Effect.Effect<void>>();
  readonly #queued: QueuedAheadDraw[] = [];
  public readonly awaitAll: Effect.Effect<void>;

  public constructor() {
    this.awaitAll = Effect.suspend(() => {
      const entries = [...this.#pending.entries()];
      if (entries.length === ZERO) {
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

  #setPrewarming(flag: boolean): void {
    this.#prewarming = flag;
  }

  #pushQueued(entry: QueuedAheadDraw): void {
    this.#queued.push(entry);
  }

  #drainQueued(): readonly QueuedAheadDraw[] {
    return this.#queued.splice(ZERO);
  }

  public sketchPipelines(
    draw: () => Effect.Effect<void>,
    advanceFrame: () => Effect.Effect<number>,
  ): Effect.Effect<void> {
    const setFlag = (flag: boolean): void => {
      this.#setPrewarming(flag);
    };
    const awaitPending = this.awaitAll;
    return Effect.gen(function* runSketch() {
      setFlag(true);
      yield* draw().pipe(
        Effect.ensuring(
          Effect.sync(() => {
            setFlag(false);
          }),
        ),
      );
      yield* awaitPending;
      yield* advanceFrame();
    });
  }

  public drawAhead(
    draw: (drawn: boolean) => Effect.Effect<void>,
    sweep?: () => Effect.Effect<void>,
  ): Effect.Effect<void> {
    const push = (entry: QueuedAheadDraw): void => {
      this.#pushQueued(entry);
    };
    const setFlag = (flag: boolean): void => {
      this.#setPrewarming(flag);
    };
    return Effect.gen(function* runAhead() {
      setFlag(true);
      yield* draw(false).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            setFlag(false);
          }),
        ),
      );
      let entry: QueuedAheadDraw = { draw };
      if (Predicate.isNotUndefined(sweep)) {
        entry = { draw, sweep };
      }
      push(entry);
    });
  }

  public finishDraws(advanceFrame: () => Effect.Effect<number>): Effect.Effect<void> {
    const awaitPending = this.awaitAll;
    const drain = (): readonly QueuedAheadDraw[] => this.#drainQueued();
    return Effect.gen(function* runFinish() {
      yield* awaitPending;
      yield* advanceFrame();
      for (const item of drain()) {
        yield* item.draw(true);
        if (Predicate.isNotUndefined(item.sweep)) {
          yield* item.sweep();
        }
      }
    });
  }
}

export const createPrewarmController = (): PrewarmController => new PrewarmQueue();
