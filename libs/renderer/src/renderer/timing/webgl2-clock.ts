import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Option, Predicate, pipe } from "effect";

import { NANOS_PER_MILLI } from "./gpu-clock.ts";
import type { GpuClock, GpuSpan } from "./gpu-clock.ts";

/** @hime5 effect-three.renderer.timing.webgl2-extension */
interface ElapsedTimeExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/** @hime5 effect-three.renderer.timing.webgl2-poll */
const POLL_INTERVAL = "2 millis";

const toSpan = (nanos: readonly number[]): GpuSpan => ({
  start: Option.none(),
  end: Option.none(),
  delta: EffNumber.sumAll(nanos) / NANOS_PER_MILLI,
});

class WebGl2Clock implements GpuClock {
  readonly #gl: WebGL2RenderingContext;
  readonly #extension: ElapsedTimeExtension;
  readonly #open = new Set<WebGLQuery[]>();
  readonly #pending = new Set<WebGLQuery>();
  readonly #elapsed = new WeakMap<WebGLQuery, number>();
  #isMeasuring = false;

  public constructor(gl: WebGL2RenderingContext, extension: ElapsedTimeExtension) {
    this.#gl = gl;
    this.#extension = extension;
  }

  public isRunning = (): boolean => this.#open.size > NOTHING;

  #stop(): void {
    if (this.#isMeasuring) {
      this.#gl.endQuery(this.#extension.TIME_ELAPSED_EXT);
      this.#gl.flush();
      this.#isMeasuring = false;
    }
  }

  #resume(): void {
    if (!this.isRunning()) {
      return;
    }
    const query = this.#gl.createQuery();
    if (Predicate.isNull(query)) {
      return;
    }
    this.#gl.beginQuery(this.#extension.TIME_ELAPSED_EXT, query);
    this.#isMeasuring = true;
    this.#pending.add(query);
    for (const queries of this.#open) {
      queries.push(query);
    }
  }

  #isReady(query: WebGLQuery): boolean {
    return this.#gl.getQueryParameter(query, this.#gl.QUERY_RESULT_AVAILABLE) === true;
  }

  #settle(query: WebGLQuery, isDisjoint: boolean): void {
    if (!isDisjoint) {
      const nanos: unknown = this.#gl.getQueryParameter(query, this.#gl.QUERY_RESULT);
      if (Predicate.isNumber(nanos)) {
        this.#elapsed.set(query, nanos);
      }
    }
    this.#pending.delete(query);
    this.#gl.deleteQuery(query);
  }

  #collect(): void {
    const isDisjoint = this.#gl.getParameter(this.#extension.GPU_DISJOINT_EXT) === true;
    for (const query of this.#pending) {
      if (isDisjoint || this.#isReady(query)) {
        this.#settle(query, isDisjoint);
      }
    }
  }

  readonly #settled = (queries: readonly WebGLQuery[]): Effect.Effect<void> =>
    Effect.suspend(() => {
      this.#collect();
      if (
        pipe(
          queries,
          EffArray.some((query) => this.#pending.has(query)),
        )
      ) {
        return Effect.andThen(Effect.sleep(POLL_INTERVAL), this.#settled(queries));
      }
      return Effect.void;
    });

  readonly #read = (queries: readonly WebGLQuery[]): Option.Option<GpuSpan> =>
    pipe(
      queries,
      EffArray.map((query) => Option.fromUndefinedOr(this.#elapsed.get(query))),
      Option.all,
      Option.map(toSpan),
    );

  public open = (): ReturnType<GpuClock["open"]> => {
    const queries: WebGLQuery[] = [];
    this.#stop();
    this.#open.add(queries);
    this.#resume();
    return () => {
      this.#stop();
      this.#open.delete(queries);
      this.#resume();
      return this.#settled(queries).pipe(Effect.map(() => this.#read(queries)));
    };
  };
}

export const makeWebGl2Clock = (
  gl: WebGL2RenderingContext,
  extension: ElapsedTimeExtension,
): GpuClock => new WebGl2Clock(gl, extension);
