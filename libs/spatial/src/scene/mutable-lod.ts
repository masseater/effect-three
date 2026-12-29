import { ONE, ZERO } from "@effect-three/core/numbers";
import { createVec3 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type {
  CameraMatrixSource,
  MutableObject3D,
  MutableVec3,
  Object3DChildRef,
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
  readonly onUpdate?: LodUpdateHook;
}

/** @hime5 effect-three.scene.mutable-lod.handle */
export interface MutableLod extends MutableObject3D {
  autoUpdate: boolean;
  readonly levels: readonly LodLevel[];
  onUpdate: Option.Option<LodUpdateHook>;
  readonly addLevel: (
    object: Object3DChildRef,
    distance?: number,
    hysteresis?: number,
  ) => MutableLod;
  readonly getCurrentLevel: () => number;
  readonly getObjectForDistance: (distance: number) => Option.Option<Object3DChildRef>;
  readonly setOnUpdate: (hook: Option.Option<LodUpdateHook>) => MutableLod;
  readonly update: (camera: CameraMatrixSource) => MutableLod;
}

class MutableLodImpl extends MutableObject3DBase implements MutableLod {
  public autoUpdate: boolean;
  public onUpdate: Option.Option<LodUpdateHook>;
  readonly #levels: LodLevel[] = [];
  #currentLevel = ZERO;
  readonly #camPos: MutableVec3 = createVec3();
  readonly #selfPos: MutableVec3 = createVec3();

  public constructor(options: LodOptions = {}) {
    super("lod", options);
    this.autoUpdate = options.autoUpdate ?? true;
    this.onUpdate = Option.fromUndefinedOr(options.onUpdate);
  }

  public get levels(): readonly LodLevel[] {
    return this.#levels;
  }

  public addLevel(object: Object3DChildRef, distance = ZERO, hysteresis = ZERO): MutableLod {
    const absDist = Math.abs(distance);
    let insertAt = ZERO;
    while (insertAt < this.#levels.length) {
      const existing = this.#levels[insertAt];
      if (Predicate.isNotUndefined(existing) && absDist < existing.distance) {
        break;
      }
      insertAt += ONE;
    }
    this.#levels.splice(insertAt, ZERO, { object, distance: absDist, hysteresis });
    this.add(object);
    return this;
  }

  public getCurrentLevel(): number {
    return this.#currentLevel;
  }

  public getObjectForDistance(distance: number): Option.Option<Object3DChildRef> {
    if (this.#levels.length === ZERO) {
      return Option.none();
    }
    let idx = ONE;
    while (idx < this.#levels.length) {
      const level = this.#levels[idx];
      if (Predicate.isNotUndefined(level) && distance < level.distance) {
        break;
      }
      idx += ONE;
    }
    return Option.fromUndefinedOr(this.#levels[idx - ONE]).pipe(
      Option.map((entry) => entry.object),
    );
  }

  public setOnUpdate(hook: Option.Option<LodUpdateHook>): MutableLod {
    this.onUpdate = hook;
    return this;
  }

  #levelThreshold(idx: number, level: LodLevel): number {
    if (this.#currentLevel >= idx) {
      return level.distance - level.distance * level.hysteresis;
    }
    return level.distance;
  }

  #selectLevelIndex(distance: number): number {
    let selected = ZERO;
    for (let idx = ONE; idx < this.#levels.length; idx += ONE) {
      const level = this.#levels[idx];
      if (Predicate.isUndefined(level) || distance < this.#levelThreshold(idx, level)) {
        break;
      }
      selected = idx;
    }
    return selected;
  }

  #applyLevelVisibility(activeIdx: number): void {
    for (let idx = ZERO; idx < this.#levels.length; idx += ONE) {
      const level = this.#levels[idx];
      if (Predicate.isNotUndefined(level)) {
        level.object.setVisible(idx === activeIdx);
      }
    }
    this.#currentLevel = activeIdx;
  }

  public update(camera: CameraMatrixSource): MutableLod {
    if (Option.isSome(this.onUpdate)) {
      this.onUpdate.value(camera);
      return this;
    }
    if (this.#levels.length <= ONE) {
      return this;
    }
    camera.getWorldPosition(this.#camPos);
    this.getWorldPosition(this.#selfPos);
    const distance = this.#camPos.distanceTo(this.#selfPos);
    this.#applyLevelVisibility(this.#selectLevelIndex(distance));
    return this;
  }
}

export const createLod = (options: LodOptions = {}): MutableLod => new MutableLodImpl(options);
