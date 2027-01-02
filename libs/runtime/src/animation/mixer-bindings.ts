import { FLIPPED, NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { PoolUsage } from "./action-types.ts";
import type { MixedAction } from "./action.ts";
import type { KeyframeTrackDescriptor } from "./contract.ts";
import { bindProperty } from "./object-group.ts";
import { Partition } from "./partition.ts";
import { createPropertyMixer } from "./property-mixer.ts";
import type { PropertyMixer } from "./property-mixer.ts";
import { sampledSize } from "./tracks.ts";
import { UseCounter } from "./use-counter.ts";

export class MixerBindings {
  readonly #pool = new Partition<PropertyMixer>();
  readonly #byRoot = new Map<object, Map<string, PropertyMixer>>();
  readonly #references = new UseCounter<PropertyMixer>();
  readonly #uses = new UseCounter<PropertyMixer>();

  public get usage(): PoolUsage {
    return { total: this.#pool.size, inUse: this.#pool.boundary };
  }

  #mixerFor(
    root: object,
    track: KeyframeTrackDescriptor,
    previous: Option.Option<PropertyMixer>,
  ): PropertyMixer {
    const byName = this.#byRoot.getOrInsertComputed(root, () => new Map<string, PropertyMixer>());
    return byName.getOrInsertComputed(track.name, () => {
      const mixer = Option.getOrElse(previous, () =>
        createPropertyMixer(bindProperty(root, track.name), track.kind, sampledSize(track)),
      );
      this.#pool.append(mixer);
      return mixer;
    });
  }

  public attach(action: MixedAction): void {
    const root = action.getRoot();
    const mixers = EffArray.map((track: KeyframeTrackDescriptor, index) =>
      this.#mixerFor(root, track, Option.fromUndefinedOr(action.mixers[index])),
    )(action.getClip().tracks);
    for (const mixer of mixers) {
      this.#references.change(mixer, WHOLE);
    }
    action.setMixers(mixers);
  }

  public acquire(action: MixedAction): void {
    for (const mixer of action.mixers) {
      if (this.#uses.change(mixer, WHOLE) === WHOLE) {
        this.#pool.moveToFront(mixer);
        mixer.saveOriginalState();
      }
    }
  }

  public release(action: MixedAction): void {
    for (const mixer of action.mixers) {
      if (this.#uses.change(mixer, FLIPPED) === NOTHING) {
        mixer.restoreOriginalState();
        this.#pool.moveToBack(mixer);
      }
    }
  }

  #drop(mixer: PropertyMixer): void {
    const { rootNode, path } = mixer.binding;
    this.#pool.remove(mixer);
    this.#references.forget(mixer);
    this.#uses.forget(mixer);
    const byName = this.#byRoot.get(rootNode) ?? new Map<string, PropertyMixer>();
    byName.delete(path);
    if (byName.size === NO_ITEMS) {
      this.#byRoot.delete(rootNode);
    }
  }

  public detach(action: MixedAction): void {
    for (const mixer of action.mixers) {
      if (this.#references.change(mixer, FLIPPED) === NOTHING) {
        this.#drop(mixer);
      }
    }
  }

  public dropRoot(root: object): void {
    const byName = this.#byRoot.get(root) ?? new Map<string, PropertyMixer>();
    for (const mixer of EffArray.fromIterable(byName.values())) {
      mixer.restoreOriginalState();
      this.#drop(mixer);
    }
  }

  public apply(): void {
    const active = this.#pool.items.slice(NOTHING, this.#pool.boundary);
    for (const mixer of active) {
      mixer.apply();
    }
  }
}
