import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import type { ActionSettings, AnimationAction, AnimationMixerEvent } from "./action-types.ts";
import type {
  AnimationBlendMode,
  AnimationClipDescriptor,
  AnimationLoopMode,
  KeyframeTrackDescriptor,
} from "./contract.ts";
import { controlRamp, isRampOver, sampleRamp } from "./fade.ts";
import type { ControlRamp } from "./fade.ts";
import { advanceLoop } from "./loop.ts";
import type { LoopState } from "./loop.ts";
import type { PropertyMixer } from "./property-mixer.ts";
import { evaluateKeyframeTrackAt, evaluateStringTrackAt } from "./tracks.ts";
import type { TrackEndings } from "./tracks.ts";

/** @hime5 effect-three.runtime.action.defaults */
const DEFAULTS: Omit<ActionSettings, "blendMode"> = {
  loopMode: "repeat",
  repetitions: Number.POSITIVE_INFINITY,
  time: 0,
  timeScale: 1,
  weight: 1,
  paused: false,
  enabled: true,
  clampWhenFinished: false,
  zeroSlopeAtStart: true,
  zeroSlopeAtEnd: true,
};

/** @hime5 effect-three.runtime.action.host */
export interface ActionHost {
  readonly now: () => number;
  readonly activate: () => void;
  readonly deactivate: () => void;
  readonly isActive: () => boolean;
  readonly emit: (event: AnimationMixerEvent) => void;
  readonly countRamp: (change: number) => void;
}

/** @hime5 effect-three.runtime.action.tick */
export interface ActionTick {
  readonly time: number;
  readonly deltaTime: number;
  readonly direction: number;
}

const sampleTrack = (
  track: KeyframeTrackDescriptor,
  time: number,
  endings: TrackEndings,
): readonly (number | string)[] => {
  if (track.kind === "string") {
    return evaluateStringTrackAt(track, time);
  }
  return evaluateKeyframeTrackAt(track, time, endings);
};

/** @hime5 effect-three.runtime.action.mixed-action */
export interface MixedAction extends AnimationAction {
  readonly mixers: readonly PropertyMixer[];
  readonly setMixers: (mixers: readonly PropertyMixer[]) => void;
  readonly rewind: () => void;
  readonly update: (tick: ActionTick) => void;
}

class ClipAction implements MixedAction {
  readonly #host: ActionHost;
  readonly #clip: AnimationClipDescriptor;
  readonly #root: object;
  #settings: ActionSettings;
  #mixers: readonly PropertyMixer[] = [];
  #loopCount = FLIPPED;
  #endings: TrackEndings = {};
  #startTime = Option.none<number>();
  #fade = Option.none<ControlRamp>();
  #warp = Option.none<ControlRamp>();
  #restoredTimeScale = Option.none<number>();
  #effectiveWeight = WHOLE;
  #effectiveTimeScale = WHOLE;

  public constructor(
    host: (action: MixedAction) => ActionHost,
    source: Readonly<{
      clip: AnimationClipDescriptor;
      root: object;
      blendMode: AnimationBlendMode;
    }>,
  ) {
    this.#host = host(this);
    this.#clip = source.clip;
    this.#root = source.root;
    this.#settings = { ...DEFAULTS, blendMode: source.blendMode };
  }

  public get settings(): ActionSettings {
    return this.#settings;
  }

  public get mixers(): readonly PropertyMixer[] {
    return this.#mixers;
  }

  public setMixers(mixers: readonly PropertyMixer[]): void {
    this.#mixers = mixers;
  }

  public configure(settings: Readonly<Partial<ActionSettings>>): this {
    this.#settings = { ...this.#settings, ...settings };
    return this;
  }

  public getClip(): AnimationClipDescriptor {
    return this.#clip;
  }

  public getRoot(): object {
    return this.#root;
  }

  public play(): this {
    this.#host.activate();
    return this;
  }

  public stop(): this {
    this.#host.deactivate();
    return this.reset();
  }

  public rewind(): void {
    this.configure({ time: 0 });
    this.#loopCount = FLIPPED;
  }

  public reset(): this {
    this.rewind();
    this.configure({ paused: false, enabled: true });
    this.#startTime = Option.none();
    return this.stopFading().stopWarping();
  }

  public isRunning(): boolean {
    const { enabled, paused, timeScale } = this.#settings;
    return (
      enabled &&
      !paused &&
      timeScale !== NOTHING &&
      Option.isNone(this.#startTime) &&
      this.#host.isActive()
    );
  }

  public isScheduled(): boolean {
    return this.#host.isActive();
  }

  public startAt(time: number): this {
    this.#startTime = Option.some(time);
    return this;
  }

  public setLoop(loopMode: AnimationLoopMode, repetitions: number): this {
    return this.configure({ loopMode, repetitions });
  }

  public setEffectiveWeight(weight: number): this {
    this.configure({ weight });
    this.#effectiveWeight = weight * Number(this.#settings.enabled);
    return this.stopFading();
  }

  public getEffectiveWeight(): number {
    return this.#effectiveWeight;
  }

  public setEffectiveTimeScale(timeScale: number): this {
    this.configure({ timeScale });
    this.#effectiveTimeScale = timeScale * Number(!this.#settings.paused);
    return this.stopWarping();
  }

  public getEffectiveTimeScale(): number {
    return this.#effectiveTimeScale;
  }

  #startFade(duration: number, values: readonly [number, number]): this {
    if (Option.isNone(this.#fade)) {
      this.#host.countRamp(WHOLE);
    }
    this.#fade = Option.some(controlRamp(this.#host.now(), duration, values));
    return this;
  }

  public fadeIn(duration: number): this {
    return this.#startFade(duration, [NOTHING, WHOLE]);
  }

  public fadeOut(duration: number): this {
    return this.#startFade(duration, [WHOLE, NOTHING]);
  }

  public crossFadeFrom(fadeOutAction: AnimationAction, duration: number, warp = false): this {
    fadeOutAction.fadeOut(duration);
    this.fadeIn(duration);
    if (warp) {
      const entering = this.#clip.duration;
      const leaving = fadeOutAction.getClip().duration;
      fadeOutAction.warpAndRestore(WHOLE, leaving / entering, duration);
      this.warpAndRestore(entering / leaving, WHOLE, duration);
    }
    return this;
  }

  public crossFadeTo(fadeInAction: AnimationAction, duration: number, warp = false): this {
    fadeInAction.crossFadeFrom(this, duration, warp);
    return this;
  }

  public stopFading(): this {
    if (Option.isSome(this.#fade)) {
      this.#fade = Option.none();
      this.#host.countRamp(FLIPPED);
    }
    return this;
  }

  public setDuration(duration: number): this {
    this.configure({ timeScale: this.#clip.duration / duration });
    return this.stopWarping();
  }

  public syncWith(action: AnimationAction): this {
    const { time, timeScale } = action.settings;
    this.configure({ time, timeScale });
    return this.stopWarping();
  }

  public halt(duration: number): this {
    return this.warp(this.#effectiveTimeScale, NOTHING, duration);
  }

  public warp(start: number, end: number, duration: number): this {
    const { timeScale } = this.#settings;
    if (Option.isNone(this.#warp)) {
      this.#host.countRamp(WHOLE);
    }
    this.#warp = Option.some(
      controlRamp(this.#host.now(), duration, [start / timeScale, end / timeScale]),
    );
    return this;
  }

  public warpAndRestore(start: number, end: number, duration: number): this {
    this.#restoredTimeScale = Option.some(this.#settings.timeScale);
    return this.warp(start, end, duration);
  }

  public stopWarping(): this {
    if (Option.isSome(this.#warp)) {
      this.#warp = Option.none();
      this.#host.countRamp(FLIPPED);
    }
    this.#restoredTimeScale = Option.none();
    return this;
  }

  #scheduledDelta({ time, deltaTime, direction }: ActionTick): number {
    if (Option.isNone(this.#startTime)) {
      return deltaTime;
    }
    const running = (time - this.#startTime.value) * direction;
    if (running < NOTHING || direction === NOTHING) {
      return NOTHING;
    }
    this.#startTime = Option.none();
    return direction * running;
  }

  #updateWeight(time: number): number {
    let weight = this.#settings.weight * Number(this.#settings.enabled);
    if (this.#settings.enabled && Option.isSome(this.#fade)) {
      const ramp = this.#fade.value;
      const faded = sampleRamp(ramp, time);
      weight *= faded;
      if (isRampOver(ramp, time)) {
        this.stopFading();
        this.configure({ enabled: faded !== NOTHING });
      }
    }
    this.#effectiveWeight = weight;
    return weight;
  }

  #endWarp(reached: number): number {
    let timeScale = reached;
    if (reached === NOTHING) {
      this.configure({ paused: true });
    } else {
      timeScale = Option.getOrElse(this.#restoredTimeScale, () => reached);
      this.configure({ timeScale });
    }
    this.stopWarping();
    return timeScale;
  }

  #updateTimeScale(time: number): number {
    let timeScale = this.#settings.timeScale * Number(!this.#settings.paused);
    if (!this.#settings.paused && Option.isSome(this.#warp)) {
      const ramp = this.#warp.value;
      timeScale *= sampleRamp(ramp, time);
      if (isRampOver(ramp, time)) {
        timeScale = this.#endWarp(timeScale);
      }
    }
    this.#effectiveTimeScale = timeScale;
    return timeScale;
  }

  #announce({ isFinished, isLooped, loopDelta, direction }: LoopState): void {
    if (isFinished) {
      const { clampWhenFinished, paused, enabled } = this.#settings;
      this.configure({
        paused: paused || clampWhenFinished,
        enabled: enabled && clampWhenFinished,
      });
      this.#host.emit({ type: "finished", action: this, direction });
    } else if (isLooped) {
      this.#host.emit({ type: "loop", action: this, loopDelta });
    }
  }

  #updateTime(deltaTime: number): number {
    const state = advanceLoop({
      settings: this.#settings,
      duration: this.#clip.duration,
      deltaTime,
      loopCount: this.#loopCount,
      endings: this.#endings,
    });
    this.#loopCount = state.loopCount;
    this.#endings = state.endings;
    this.configure({ time: state.time });
    this.#announce(state);
    return state.clipTime;
  }

  #mix(clipTime: number, weight: number): void {
    for (const [index, track] of this.#clip.tracks.entries()) {
      const sample = sampleTrack(track, clipTime, this.#endings);
      const mixer = Option.fromUndefinedOr(this.#mixers[index]);
      if (Option.isSome(mixer) && this.#settings.blendMode === "additive") {
        mixer.value.accumulateAdditive(sample, weight);
      } else if (Option.isSome(mixer)) {
        mixer.value.accumulate(sample, weight);
      }
    }
  }

  public update(tick: ActionTick): void {
    if (!this.#settings.enabled) {
      this.#updateWeight(tick.time);
      return;
    }
    const delta = this.#scheduledDelta(tick);
    const clipTime = this.#updateTime(delta * this.#updateTimeScale(tick.time));
    const weight = this.#updateWeight(tick.time);
    if (weight > NOTHING) {
      this.#mix(clipTime, weight);
    }
  }
}

export const createClipAction = (
  host: (action: MixedAction) => ActionHost,
  source: ConstructorParameters<typeof ClipAction>[1],
): MixedAction => new ClipAction(host, source);
