import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { createEventDispatcher } from "@effect-three/spatial/events";
import { Array as EffArray, Option } from "effect";

import type {
  AnimationMixer,
  AnimationMixerEvent,
  MixerControls,
  PoolUsage,
} from "./action-types.ts";
import { createClipAction } from "./action.ts";
import type { ActionHost, MixedAction } from "./action.ts";
import type { AnimationClipDescriptor } from "./contract.ts";
import { MixerBindings } from "./mixer-bindings.ts";
import { Partition } from "./partition.ts";

/** @hime5 effect-three.runtime.mixer.known-actions */
interface KnownActions {
  readonly all: Set<MixedAction>;
  readonly byRoot: Map<object, MixedAction>;
}

class ClipMixer implements AnimationMixer {
  readonly #root: object;
  readonly #events = createEventDispatcher<AnimationMixerEvent, MixerControls>(this);
  readonly #actions = new Partition<MixedAction>();
  readonly #actionsByClip = new Map<AnimationClipDescriptor, KnownActions>();
  readonly #bindings = new MixerBindings();
  readonly #ramps = { total: 0, inUse: 0 };
  #time = NOTHING;
  #timeScale: number;
  public readonly addEventListener: AnimationMixer["addEventListener"] =
    this.#events.addEventListener;
  public readonly hasEventListener: AnimationMixer["hasEventListener"] =
    this.#events.hasEventListener;
  public readonly removeEventListener: AnimationMixer["removeEventListener"] =
    this.#events.removeEventListener;

  public constructor(root: object, timeScale: number) {
    this.#root = root;
    this.#timeScale = timeScale;
  }

  public get time(): number {
    return this.#time;
  }

  public get timeScale(): number {
    return this.#timeScale;
  }

  public get stats(): Readonly<{
    actions: PoolUsage;
    bindings: PoolUsage;
    controlInterpolants: PoolUsage;
  }> {
    return {
      actions: { total: this.#actions.size, inUse: this.#actions.boundary },
      bindings: this.#bindings.usage,
      controlInterpolants: { ...this.#ramps },
    };
  }

  public setTimeScale(timeScale: number): this {
    this.#timeScale = timeScale;
    return this;
  }

  public getRoot(): object {
    return this.#root;
  }

  #countRamp(change: number): void {
    this.#ramps.inUse += change;
    this.#ramps.total = Math.max(this.#ramps.total, this.#ramps.inUse);
  }

  #remember(action: MixedAction): void {
    const known = this.#actionsByClip.getOrInsertComputed(action.getClip(), () => ({
      all: new Set<MixedAction>(),
      byRoot: new Map<object, MixedAction>(),
    }));
    known.all.add(action);
    known.byRoot.set(action.getRoot(), action);
    this.#actions.append(action);
  }

  #activate(action: MixedAction): void {
    if (this.#actions.isFront(action)) {
      return;
    }
    if (!this.#actions.has(action)) {
      this.#bindings.attach(action);
      this.#remember(action);
    }
    this.#bindings.acquire(action);
    this.#actions.moveToFront(action);
  }

  #deactivate(action: MixedAction): void {
    if (this.#actions.isFront(action)) {
      this.#bindings.release(action);
      this.#actions.moveToBack(action);
    }
  }

  #hostFor(action: MixedAction): ActionHost {
    return {
      now: (): number => this.#time,
      activate: (): void => {
        this.#activate(action);
      },
      deactivate: (): void => {
        this.#deactivate(action);
      },
      isActive: () => this.#actions.isFront(action),
      emit: (event): void => {
        this.#events.dispatchEvent(event);
      },
      countRamp: (change): void => {
        this.#countRamp(change);
      },
    };
  }

  #findAction(clip: AnimationClipDescriptor, root: object): Option.Option<MixedAction> {
    return Option.fromUndefinedOr(this.#actionsByClip.get(clip)).pipe(
      Option.flatMap(({ byRoot }) => Option.fromUndefinedOr(byRoot.get(root))),
    );
  }

  public clipAction(
    clip: AnimationClipDescriptor,
    options: Parameters<AnimationMixer["clipAction"]>[1] = {},
  ): MixedAction {
    const root = options.root ?? this.#root;
    const blendMode = options.blendMode ?? clip.blendMode;
    return Option.filter(
      this.#findAction(clip, root),
      (action) => action.settings.blendMode === blendMode,
    ).pipe(
      Option.getOrElse(() => {
        const action = createClipAction((created) => this.#hostFor(created), {
          clip,
          root,
          blendMode,
        });
        this.#bindings.attach(action);
        this.#remember(action);
        return action;
      }),
    );
  }

  public existingAction(
    clip: AnimationClipDescriptor,
    root: object = this.#root,
  ): Option.Option<MixedAction> {
    return this.#findAction(clip, root);
  }

  public stopAllAction(): this {
    const active = this.#actions.items.slice(NOTHING, this.#actions.boundary);
    for (const action of EffArray.reverse(active)) {
      action.stop();
    }
    return this;
  }

  public update(deltaTime: number): this {
    const scaled = deltaTime * this.#timeScale;
    this.#time += scaled;
    const tick = { time: this.#time, deltaTime: scaled, direction: Math.sign(scaled) };
    const count = this.#actions.boundary;
    for (let index = 0; index < count; index += STEP) {
      const action = Option.fromUndefinedOr(this.#actions.items[index]);
      if (Option.isSome(action)) {
        action.value.update(tick);
      }
    }
    this.#bindings.apply();
    return this;
  }

  public setTime(time: number): this {
    this.#time = NOTHING;
    for (const action of this.#actions.items) {
      action.rewind();
    }
    return this.update(time);
  }

  #forget(action: MixedAction): void {
    this.#deactivate(action);
    this.#actions.remove(action);
    this.#bindings.detach(action);
  }

  public uncacheClip(clip: AnimationClipDescriptor): void {
    const known = Option.fromUndefinedOr(this.#actionsByClip.get(clip));
    if (Option.isSome(known)) {
      for (const action of known.value.all) {
        this.#forget(action);
      }
      this.#actionsByClip.delete(clip);
    }
  }

  public uncacheAction(clip: AnimationClipDescriptor, root: object = this.#root): void {
    const action = this.#findAction(clip, root);
    const known = Option.fromUndefinedOr(this.#actionsByClip.get(clip));
    if (Option.isSome(action) && Option.isSome(known)) {
      this.#forget(action.value);
      known.value.all.delete(action.value);
      known.value.byRoot.delete(root);
      if (known.value.all.size === NO_ITEMS) {
        this.#actionsByClip.delete(clip);
      }
    }
  }

  public uncacheRoot(root: object): void {
    for (const clip of EffArray.fromIterable(this.#actionsByClip.keys())) {
      this.uncacheAction(clip, root);
    }
    this.#bindings.dropRoot(root);
  }
}

export const createAnimationMixer = (
  root: object,
  options: Readonly<{ timeScale?: number }> = {},
): AnimationMixer => new ClipMixer(root, options.timeScale ?? WHOLE);
