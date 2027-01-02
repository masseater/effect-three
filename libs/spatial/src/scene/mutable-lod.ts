import { createVec3 } from "@effect-three/math/math";
import { LONE_ITEM, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import type {
  CameraMatrixSource,
  MutableObject3D,
  Object3DChildRef,
  ObjectCopySource,
  SceneNodeBaseOptions,
} from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.scene.mutable-lod.level */
export interface LodLevel {
  readonly object: Object3DChildRef;
  readonly distance: number;
  readonly hysteresis: number;
}

/** @hime5 effect-three.scene.mutable-lod.update-hook */
export type LodUpdateHook = (camera: CameraMatrixSource) => void;

/** @hime5 effect-three.scene.mutable-lod.options */
export interface LodOptions extends SceneNodeBaseOptions {
  readonly autoUpdate?: boolean;
  readonly transition?: boolean;
  readonly onUpdate?: LodUpdateHook;
}

/** @hime5 effect-three.scene.mutable-lod.handle */
export interface MutableLod extends MutableObject3D {
  autoUpdate: boolean;
  transition: boolean;
  readonly levels: readonly LodLevel[];
  onUpdate: Option.Option<LodUpdateHook>;
  readonly addLevel: (
    object: Object3DChildRef,
    distance?: number,
    hysteresis?: number,
  ) => MutableLod;
  readonly removeLevel: (distance: number) => boolean;
  readonly getCurrentLevel: () => number;
  readonly getTransitionProgress: () => number;
  readonly getObjectForDistance: (distance: number) => Option.Option<Object3DChildRef>;
  readonly setOnUpdate: (hook: Option.Option<LodUpdateHook>) => MutableLod;
  readonly update: (camera: CameraMatrixSource) => MutableLod;
  readonly clone: (recursive?: boolean) => MutableLod;
}

class MutableLodImpl extends MutableObject3DBase implements MutableLod {
  public autoUpdate: boolean;
  public transition: boolean;
  public onUpdate: Option.Option<LodUpdateHook>;
  readonly #levels: LodLevel[] = [];
  #currentLevel = NOTHING;
  #transitionProgress = NOTHING;

  public constructor(options: LodOptions = {}) {
    super("lod", options);
    this.autoUpdate = options.autoUpdate ?? true;
    this.transition = options.transition ?? false;
    this.onUpdate = Option.fromUndefinedOr(options.onUpdate);
  }

  public get levels(): readonly LodLevel[] {
    return this.#levels;
  }

  public addLevel(object: Object3DChildRef, distance = NOTHING, hysteresis = NOTHING): this {
    const reach = Math.abs(distance);
    const place = pipe(
      this.#levels,
      EffArray.findFirstIndex((level) => reach < level.distance),
      Option.getOrElse(() => this.#levels.length),
    );
    this.#levels.splice(place, NOTHING, { object, distance: reach, hysteresis });
    return this.add(object);
  }

  public removeLevel(distance: number): boolean {
    const place = pipe(
      this.#levels,
      EffArray.findFirstIndex((level) => level.distance === distance),
    );
    if (Option.isNone(place)) {
      return false;
    }
    for (const { object } of this.#levels.splice(place.value, WHOLE)) {
      this.remove(object);
    }
    return true;
  }

  public getCurrentLevel(): number {
    return this.#currentLevel;
  }

  public getTransitionProgress(): number {
    return this.#transitionProgress;
  }

  #reachOf(level: LodLevel): number {
    if (level.object.visible && !this.transition) {
      return level.distance - level.distance * level.hysteresis;
    }
    return level.distance;
  }

  #levelAt(distance: number): number {
    let chosen = 0;
    for (const level of this.#levels.slice(WHOLE)) {
      if (distance < this.#reachOf(level)) {
        break;
      }
      chosen += STEP;
    }
    return chosen;
  }

  public getObjectForDistance(distance: number): Option.Option<Object3DChildRef> {
    return EffArray.get(this.#levels, this.#levelAt(distance)).pipe(
      Option.map(({ object }) => object),
    );
  }

  public setOnUpdate(hook: Option.Option<LodUpdateHook>): this {
    this.onUpdate = hook;
    return this;
  }

  #progressInto(next: Option.Option<LodLevel>, distance: number): number {
    if (!this.transition || Option.isNone(next) || next.value.hysteresis <= NOTHING) {
      return NOTHING;
    }
    const end = next.value.distance;
    const start = end * (WHOLE - Math.min(next.value.hysteresis, WHOLE));
    return Math.max(NOTHING, (distance - start) / (end - start));
  }

  #show(distance: number): void {
    const current = this.#levelAt(distance);
    this.#currentLevel = current;
    this.#transitionProgress = this.#progressInto(
      EffArray.get(this.#levels, current + STEP),
      distance,
    );
    for (const [index, { object }] of this.#levels.entries()) {
      const isFadingIn = index === current + STEP && this.#transitionProgress > NOTHING;
      object.setVisible(index === current || isFadingIn);
    }
  }

  public update(camera: CameraMatrixSource): this {
    if (Option.isSome(this.onUpdate)) {
      this.onUpdate.value(camera);
      return this;
    }
    if (this.#levels.length > LONE_ITEM) {
      const eye = createVec3().setFromMatrixPosition(camera.matrixWorld);
      const here = createVec3().setFromMatrixPosition(this.matrixWorld);
      this.#show(eye.distanceTo(here) / (camera.zoom ?? WHOLE));
    }
    return this;
  }

  public override copy(source: ObjectCopySource): this {
    super.copy(source, false);
    if (source instanceof MutableLodImpl) {
      for (const level of source.levels) {
        this.addLevel(level.object.clone(), level.distance, level.hysteresis);
      }
      this.autoUpdate = source.autoUpdate;
      this.transition = source.transition;
      this.onUpdate = source.onUpdate;
    }
    return this;
  }

  public override clone(): MutableLod {
    return new MutableLodImpl().copy(this);
  }
}

export const createLod = (options: LodOptions = {}): MutableLod => new MutableLodImpl(options);
