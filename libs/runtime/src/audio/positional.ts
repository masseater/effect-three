import { WHOLE } from "@effect-three/numbers";

import type { AudioListener } from "./listener.ts";
import { placeAtOnce, placeIn, slideTo, slides } from "./place.ts";
import { SoundImpl } from "./sound.ts";
import type { Sound } from "./sound.ts";

/** @hime5 effect-three.runtime.audio.positional */
interface PositionalSound extends Sound {
  readonly panner: PannerNode;
  readonly getRefDistance: () => number;
  readonly setRefDistance: (distance: number) => PositionalSound;
  readonly getRolloffFactor: () => number;
  readonly setRolloffFactor: (factor: number) => PositionalSound;
  readonly getDistanceModel: () => DistanceModelType;
  readonly setDistanceModel: (model: DistanceModelType) => PositionalSound;
  readonly getMaxDistance: () => number;
  readonly setMaxDistance: (distance: number) => PositionalSound;
  readonly setDirectionalCone: (
    innerAngle: number,
    outerAngle: number,
    outerGain: number,
  ) => PositionalSound;
  readonly clone: (recursive?: boolean) => PositionalSound;
}

class PositionalSoundImpl extends SoundImpl implements PositionalSound {
  public readonly panner: PannerNode;

  public constructor(listener: AudioListener) {
    super(listener);
    this.panner = this.context.createPanner();
    this.panner.panningModel = "HRTF";
    this.panner.connect(this.gain);
  }

  public override getOutput(): AudioNode {
    return this.panner;
  }

  public override connect(): this {
    super.connect();
    this.panner.connect(this.gain);
    return this;
  }

  public override disconnect(): this {
    super.disconnect();
    this.panner.disconnect(this.gain);
    return this;
  }

  public getRefDistance(): number {
    return this.panner.refDistance;
  }

  public setRefDistance(distance: number): this {
    this.panner.refDistance = distance;
    return this;
  }

  public getRolloffFactor(): number {
    return this.panner.rolloffFactor;
  }

  public setRolloffFactor(factor: number): this {
    this.panner.rolloffFactor = factor;
    return this;
  }

  public getDistanceModel(): DistanceModelType {
    return this.panner.distanceModel;
  }

  public setDistanceModel(model: DistanceModelType): this {
    this.panner.distanceModel = model;
    return this;
  }

  public getMaxDistance(): number {
    return this.panner.maxDistance;
  }

  public setMaxDistance(distance: number): this {
    this.panner.maxDistance = distance;
    return this;
  }

  public setDirectionalCone(innerAngle: number, outerAngle: number, outerGain: number): this {
    this.panner.coneInnerAngle = innerAngle;
    this.panner.coneOuterAngle = outerAngle;
    this.panner.coneOuterGain = outerGain;
    return this;
  }

  public override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    if (this.isPlaying || !this.hasPlaybackControl) {
      this.#follow();
    }
  }

  #follow(): void {
    const { panner } = this;
    const { position, ahead, above } = placeIn(this.matrixWorld, WHOLE);
    if (!slides(panner)) {
      placeAtOnce(panner, { position, ahead, above });
      return;
    }
    const endTime = this.context.currentTime + this.listener.timeDelta;
    slideTo([panner.positionX, panner.positionY, panner.positionZ], position, endTime);
    slideTo([panner.orientationX, panner.orientationY, panner.orientationZ], ahead, endTime);
  }

  public override clone(recursive = true): PositionalSound {
    return new PositionalSoundImpl(this.listener).copy(this, recursive);
  }
}

export const createPositionalAudio = (listener: AudioListener): PositionalSound =>
  new PositionalSoundImpl(listener);
