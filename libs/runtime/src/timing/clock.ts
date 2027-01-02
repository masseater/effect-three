import { NOTHING } from "@effect-three/numbers";

import { MILLISECONDS } from "./timer.ts";

/** @hime5 effect-three.runtime.timing.clock */
interface Clock {
  readonly autoStart: boolean;
  readonly startTime: number;
  readonly oldTime: number;
  readonly elapsedTime: number;
  readonly running: boolean;
  readonly start: () => void;
  readonly stop: () => void;
  readonly getElapsedTime: () => number;
  readonly getDelta: () => number;
}

class ClockImpl implements Clock {
  public autoStart: boolean;
  public startTime = NOTHING;
  public oldTime = NOTHING;
  public elapsedTime = NOTHING;
  public running = false;

  public constructor(autoStart: boolean) {
    this.autoStart = autoStart;
  }

  public start(): void {
    this.startTime = performance.now();
    this.oldTime = this.startTime;
    this.elapsedTime = NOTHING;
    this.running = true;
  }

  public stop(): void {
    this.getElapsedTime();
    this.running = false;
    this.autoStart = false;
  }

  public getElapsedTime(): number {
    this.getDelta();
    return this.elapsedTime;
  }

  public getDelta(): number {
    if (this.running) {
      return this.#advance();
    }
    if (this.autoStart) {
      this.start();
    }
    return NOTHING;
  }

  #advance(): number {
    const now = performance.now();
    const delta = (now - this.oldTime) / MILLISECONDS;
    this.oldTime = now;
    this.elapsedTime += delta;
    return delta;
  }
}

export const createClock = (autoStart = true): Clock => new ClockImpl(autoStart);
