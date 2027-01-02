import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { objectClass } from "@effect-three/spatial/scene";
import type { createObject3D } from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";

import type { SoundContext } from "./context.ts";
import { EASE_SECONDS } from "./listener.ts";
import type { AudioListener } from "./listener.ts";

type ObjectHandle = ReturnType<typeof createObject3D>;

type CopySource = Parameters<ObjectHandle["copy"]>[0];

/** @hime5 effect-three.runtime.audio.source-kind */
type SoundSourceKind = "empty" | "buffer" | "audioNode" | "mediaNode" | "mediaStreamNode";

/** @hime5 effect-three.runtime.audio.play-options */
interface PlayOptions {
  autoplay: boolean;
  offset: number;
  duration: Option.Option<number>;
  readonly loopStart: number;
  readonly loopEnd: number;
}

/** @hime5 effect-three.runtime.audio.sound */
export interface Sound extends ObjectHandle, PlayOptions {
  readonly listener: AudioListener;
  readonly context: SoundContext;
  readonly gain: GainNode;
  readonly buffer: Option.Option<AudioBuffer>;
  readonly source: Option.Option<AudioNode>;
  readonly sourceType: SoundSourceKind;
  readonly isPlaying: boolean;
  readonly hasPlaybackControl: boolean;
  readonly getOutput: () => AudioNode;
  readonly setNodeSource: (node: AudioNode) => Sound;
  readonly setMediaElementSource: (element: HTMLMediaElement) => Sound;
  readonly setMediaStreamSource: (stream: MediaStream) => Sound;
  readonly setBuffer: (buffer: AudioBuffer) => Sound;
  readonly play: (delay?: number) => Sound;
  readonly pause: () => Sound;
  readonly stop: (delay?: number) => Sound;
  readonly connect: () => Sound;
  readonly disconnect: () => Sound;
  readonly getFilters: () => readonly AudioNode[];
  readonly setFilters: (filters: readonly AudioNode[]) => Sound;
  readonly getFilter: () => Option.Option<AudioNode>;
  readonly setFilter: (filter: Option.Option<AudioNode>) => Sound;
  readonly getDetune: () => number;
  readonly setDetune: (cents: number) => Sound;
  readonly getPlaybackRate: () => number;
  readonly setPlaybackRate: (rate: number) => Sound;
  readonly getLoop: () => boolean;
  readonly setLoop: (loop: boolean) => Sound;
  readonly setLoopStart: (seconds: number) => Sound;
  readonly setLoopEnd: (seconds: number) => Sound;
  readonly getVolume: () => number;
  readonly setVolume: (volume: number) => Sound;
  readonly onEnded: () => void;
  readonly clone: (recursive?: boolean) => Sound;
}

export class SoundImpl extends objectClass() implements Sound {
  public readonly listener: AudioListener;
  public readonly context: SoundContext;
  public readonly gain: GainNode;
  public autoplay = false;
  public offset = NOTHING;
  public duration: Option.Option<number> = Option.none();
  public loopStart = NOTHING;
  public loopEnd = NOTHING;
  public buffer: Option.Option<AudioBuffer> = Option.none();
  public source: Option.Option<AudioNode> = Option.none();
  public sourceType: SoundSourceKind = "empty";
  public isPlaying = false;
  public hasPlaybackControl = true;
  #player: Option.Option<AudioBufferSourceNode> = Option.none();
  #detune = NOTHING;
  #loop = false;
  #playbackRate = WHOLE;
  #startedAt = NOTHING;
  #progress = NOTHING;
  #connected = false;
  #filters: readonly AudioNode[] = [];
  readonly #onEnded = (): void => {
    this.onEnded();
  };

  public constructor(listener: AudioListener) {
    super("object");
    this.listener = listener;
    this.context = listener.context;
    this.gain = this.context.createGain();
    this.gain.connect(listener.getInput());
  }

  public getOutput(): AudioNode {
    return this.gain;
  }

  #setOutsideSource(kind: SoundSourceKind, node: AudioNode): this {
    this.hasPlaybackControl = false;
    this.sourceType = kind;
    this.source = Option.some(node);
    return this.connect();
  }

  public setNodeSource(node: AudioNode): this {
    return this.#setOutsideSource("audioNode", node);
  }

  public setMediaElementSource(element: HTMLMediaElement): this {
    const { context } = this;
    if (context instanceof AudioContext) {
      return this.#setOutsideSource("mediaNode", context.createMediaElementSource(element));
    }
    return this;
  }

  public setMediaStreamSource(stream: MediaStream): this {
    const { context } = this;
    if (context instanceof AudioContext) {
      return this.#setOutsideSource("mediaStreamNode", context.createMediaStreamSource(stream));
    }
    return this;
  }

  public setBuffer(buffer: AudioBuffer): this {
    this.buffer = Option.some(buffer);
    this.sourceType = "buffer";
    if (this.autoplay) {
      this.play();
    }
    return this;
  }

  public play(delay = NOTHING): this {
    if (this.isPlaying || !this.hasPlaybackControl) {
      return this;
    }
    this.#startedAt = this.context.currentTime + delay;
    this.#start(this.#createPlayer());
    this.setDetune(this.#detune);
    this.setPlaybackRate(this.#playbackRate);
    return this.connect();
  }

  #start(player: AudioBufferSourceNode): void {
    const from = this.#progress + this.offset;
    player.start(this.#startedAt, from, Option.getOrUndefined(this.duration));
    this.isPlaying = true;
    this.source = Option.some(player);
    this.#player = Option.some(player);
  }

  #createPlayer(): AudioBufferSourceNode {
    const player = this.context.createBufferSource();
    if (Option.isSome(this.buffer)) {
      player.buffer = this.buffer.value;
    }
    player.loop = this.#loop;
    player.loopStart = this.loopStart;
    player.loopEnd = this.loopEnd;
    player.addEventListener("ended", this.#onEnded);
    return player;
  }

  #halt(when: number): void {
    if (Option.isSome(this.#player)) {
      this.#player.value.stop(when);
      this.#player.value.removeEventListener("ended", this.#onEnded);
    }
    this.isPlaying = false;
  }

  #playedLength(): number {
    const whole = Option.match(this.buffer, {
      onNone: () => NOTHING,
      onSome: (buffer) => buffer.duration,
    });
    return this.duration.pipe(
      Option.filter((seconds) => seconds > NOTHING),
      Option.getOrElse(() => whole),
    );
  }

  public pause(): this {
    if (!this.hasPlaybackControl || !this.isPlaying) {
      return this;
    }
    const passed = Math.max(this.context.currentTime - this.#startedAt, NOTHING);
    this.#progress += passed * this.#playbackRate;
    if (this.#loop) {
      this.#progress %= this.#playedLength();
    }
    this.#halt(NOTHING);
    return this;
  }

  public stop(delay = NOTHING): this {
    if (this.hasPlaybackControl) {
      this.#progress = NOTHING;
      this.#halt(this.context.currentTime + delay);
    }
    return this;
  }

  #wires(): readonly (readonly [AudioNode, AudioNode])[] {
    const nodes = [...Option.toArray(this.source), ...this.#filters, this.getOutput()];
    return EffArray.zip(nodes, EffArray.drop(nodes, STEP));
  }

  public connect(): this {
    for (const [from, to] of this.#wires()) {
      from.connect(to);
    }
    this.#connected = true;
    return this;
  }

  public disconnect(): this {
    if (this.#connected) {
      for (const [from, to] of this.#wires()) {
        from.disconnect(to);
      }
      this.#connected = false;
    }
    return this;
  }

  public getFilters(): readonly AudioNode[] {
    return this.#filters;
  }

  public setFilters(filters: readonly AudioNode[]): this {
    if (!this.#connected) {
      this.#filters = [...filters];
      return this;
    }
    this.disconnect();
    this.#filters = [...filters];
    return this.connect();
  }

  public getFilter(): Option.Option<AudioNode> {
    return EffArray.head(this.#filters);
  }

  public setFilter(filter: Option.Option<AudioNode>): this {
    return this.setFilters(Option.toArray(filter));
  }

  #ease(read: (player: AudioBufferSourceNode) => AudioParam, goal: number): void {
    if (this.isPlaying && Option.isSome(this.#player)) {
      read(this.#player.value).setTargetAtTime(goal, this.context.currentTime, EASE_SECONDS);
    }
  }

  public getDetune(): number {
    return this.#detune;
  }

  public setDetune(cents: number): this {
    this.#detune = cents;
    this.#ease((player) => player.detune, cents);
    return this;
  }

  public getPlaybackRate(): number {
    return this.#playbackRate;
  }

  public setPlaybackRate(rate: number): this {
    if (this.hasPlaybackControl) {
      this.#playbackRate = rate;
      this.#ease((player) => player.playbackRate, rate);
    }
    return this;
  }

  public onEnded(): void {
    this.isPlaying = false;
    this.#progress = NOTHING;
  }

  public getLoop(): boolean {
    return this.hasPlaybackControl && this.#loop;
  }

  public setLoop(loop: boolean): this {
    if (!this.hasPlaybackControl) {
      return this;
    }
    this.#loop = loop;
    if (this.isPlaying && Option.isSome(this.#player)) {
      this.#player.value.loop = loop;
    }
    return this;
  }

  public setLoopStart(seconds: number): this {
    this.loopStart = seconds;
    return this;
  }

  public setLoopEnd(seconds: number): this {
    this.loopEnd = seconds;
    return this;
  }

  public getVolume(): number {
    return this.gain.gain.value;
  }

  public setVolume(volume: number): this {
    this.gain.gain.setTargetAtTime(volume, this.context.currentTime, EASE_SECONDS);
    return this;
  }

  public override copy(source: CopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof SoundImpl && source.sourceType === "buffer") {
      const { autoplay, buffer, loopStart, loopEnd, offset, duration } = source;
      const { hasPlaybackControl, sourceType } = source;
      Object.assign(this, { buffer, loopStart, loopEnd, offset, duration });
      Object.assign(this, { autoplay, hasPlaybackControl, sourceType });
      this.#detune = source.#detune;
      this.#loop = source.#loop;
      this.#copyPlayback(source.#playbackRate, source.#filters);
    }
    return this;
  }

  #copyPlayback(rate: number, filters: readonly AudioNode[]): void {
    this.#playbackRate = rate;
    this.#filters = [...filters];
  }

  public override clone(recursive = true): Sound {
    return new SoundImpl(this.listener).copy(this, recursive);
  }
}

export const createAudio = (listener: AudioListener): Sound => new SoundImpl(listener);
