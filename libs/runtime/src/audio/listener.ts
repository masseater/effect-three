import { NOTHING, WHOLE } from "@effect-three/numbers";
import { objectClass } from "@effect-three/spatial/scene";
import type { createObject3D } from "@effect-three/spatial/scene";
import { Option } from "effect";

import { createTimer } from "#/timing/index.ts";

import type { SoundContext } from "./context.ts";
import { placeAtOnce, placeIn, slides, slideTo } from "./place.ts";

/** @hime5 effect-three.runtime.audio.ease-seconds */
export const EASE_SECONDS = 0.01;

/** @hime5 effect-three.runtime.audio.listener */
export interface AudioListener extends ReturnType<typeof createObject3D> {
  readonly context: SoundContext;
  readonly gain: GainNode;
  readonly timeDelta: number;
  readonly getInput: () => GainNode;
  readonly getFilter: () => Option.Option<AudioNode>;
  readonly setFilter: (filter: AudioNode) => AudioListener;
  readonly removeFilter: () => AudioListener;
  readonly getMasterVolume: () => number;
  readonly setMasterVolume: (volume: number) => AudioListener;
}

class AudioListenerImpl extends objectClass() implements AudioListener {
  public readonly context: SoundContext;
  public readonly gain: GainNode;
  public timeDelta = NOTHING;
  #filter: Option.Option<AudioNode> = Option.none();
  readonly #timer = createTimer();

  public constructor(context: SoundContext) {
    super("object");
    this.context = context;
    this.gain = context.createGain();
    this.gain.connect(context.destination);
  }

  public getInput(): GainNode {
    return this.gain;
  }

  public getFilter(): Option.Option<AudioNode> {
    return this.#filter;
  }

  #unplug(): void {
    const { destination } = this.context;
    if (Option.isNone(this.#filter)) {
      this.gain.disconnect(destination);
      return;
    }
    this.gain.disconnect(this.#filter.value);
    this.#filter.value.disconnect(destination);
  }

  public setFilter(filter: AudioNode): this {
    this.#unplug();
    this.#filter = Option.some(filter);
    this.gain.connect(filter);
    filter.connect(this.context.destination);
    return this;
  }

  public removeFilter(): this {
    if (Option.isSome(this.#filter)) {
      this.#unplug();
      this.gain.connect(this.context.destination);
      this.#filter = Option.none();
    }
    return this;
  }

  public getMasterVolume(): number {
    return this.gain.gain.value;
  }

  public setMasterVolume(volume: number): this {
    this.gain.gain.setTargetAtTime(volume, this.context.currentTime, EASE_SECONDS);
    return this;
  }

  public override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.timeDelta = this.#timer.update().getDelta();
    this.#follow();
  }

  #follow(): void {
    const { currentTime, listener } = this.context;
    const { position, ahead, above } = placeIn(this.matrixWorld, -WHOLE);
    if (!slides(listener)) {
      placeAtOnce(listener, { position, ahead, above });
      return;
    }
    const endTime = currentTime + this.timeDelta;
    slideTo([listener.positionX, listener.positionY, listener.positionZ], position, endTime);
    slideTo([listener.forwardX, listener.forwardY, listener.forwardZ], ahead, endTime);
    slideTo([listener.upX, listener.upY, listener.upZ], above, endTime);
  }
}

export const createAudioListener = (context: SoundContext): AudioListener =>
  new AudioListenerImpl(context);
