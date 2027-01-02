import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

/** @hime5 effect-three.runtime.timing.milliseconds */
export const MILLISECONDS = 1000;

/** @hime5 effect-three.runtime.timing.watched-page */
type WatchedPage = Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;

/** @hime5 effect-three.runtime.timing.timer */
interface Timer {
  readonly connect: (page: WatchedPage) => void;
  readonly disconnect: () => void;
  readonly getDelta: () => number;
  readonly getElapsed: () => number;
  readonly getTimescale: () => number;
  readonly setTimescale: (timescale: number) => Timer;
  readonly reset: () => Timer;
  readonly dispose: () => void;
  readonly update: (timestamp?: number) => Timer;
}

class TimerImpl implements Timer {
  readonly #startTime = performance.now();
  #currentTime = NOTHING;
  #delta = NOTHING;
  #elapsed = NOTHING;
  #timescale = WHOLE;
  #page: Option.Option<WatchedPage> = Option.none();
  readonly #onVisibility = (): void => {
    if (!this.#isHidden()) {
      this.reset();
    }
  };

  #isHidden(): boolean {
    return Option.exists(this.#page, ({ hidden }) => hidden);
  }

  public connect(page: WatchedPage): void {
    this.#page = Option.some(page);
    page.addEventListener("visibilitychange", this.#onVisibility, false);
  }

  public disconnect(): void {
    if (Option.isSome(this.#page)) {
      this.#page.value.removeEventListener("visibilitychange", this.#onVisibility);
    }
    this.#page = Option.none();
  }

  public getDelta(): number {
    return this.#delta / MILLISECONDS;
  }

  public getElapsed(): number {
    return this.#elapsed / MILLISECONDS;
  }

  public getTimescale(): number {
    return this.#timescale;
  }

  public setTimescale(timescale: number): this {
    this.#timescale = timescale;
    return this;
  }

  public reset(): this {
    this.#currentTime = performance.now() - this.#startTime;
    return this;
  }

  public dispose(): void {
    this.disconnect();
  }

  public update(timestamp = performance.now()): this {
    if (this.#isHidden()) {
      this.#delta = NOTHING;
      return this;
    }
    const previous = this.#currentTime;
    this.#currentTime = timestamp - this.#startTime;
    this.#delta = (this.#currentTime - previous) * this.#timescale;
    this.#elapsed += this.#delta;
    return this;
  }
}

export const createTimer = (): Timer => new TimerImpl();
