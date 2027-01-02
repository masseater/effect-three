import { FOUR, HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { quatMultiply, slerpComponents } from "@effect-three/math/math";
import { Array as EffArray, pipe } from "effect";

import type { KeyframeTrackKind } from "#/types.ts";

import type { BoundValue } from "./property-access.ts";
import type { PropertyBinding } from "./property-binding.ts";

/** @hime5 effect-three.runtime.property-mixer.region */
type Region = readonly BoundValue[];

/** @hime5 effect-three.runtime.property-mixer.rules */
interface MixRules {
  readonly blend: (base: Region, next: Region, weight: number) => Region;
  readonly add: (base: Region, next: Region, weight: number) => Region;
  readonly identity: (original: Region) => Region;
}

const numberAt = (region: Region, index: number): number => Number(region[index] ?? ZERO);

const mapRegion = (region: Region, combine: (value: number, index: number) => number): Region =>
  EffArray.map((value: BoundValue, index) => combine(Number(value), index))(region);

/** @hime5 effect-three.runtime.property-mixer.numeric */
const NUMERIC_RULES: MixRules = {
  blend: (base, next, weight) =>
    mapRegion(base, (value, index) => value * (ONE - weight) + numberAt(next, index) * weight),
  add: (base, next, weight) =>
    mapRegion(base, (value, index) => value + numberAt(next, index) * weight),
  identity: (original) => mapRegion(original, () => ZERO),
};

const turnOf = (region: Region): Parameters<typeof quatMultiply>[0] => {
  const [x = ZERO, y = ZERO, zz = ZERO, ww = ZERO] = EffArray.map(Number)(region);
  return { x, y, zz, ww };
};

const slerpRegion = (base: Region, next: Region, weight: number): Region =>
  slerpComponents(EffArray.map(Number)(base), EffArray.map(Number)(next), weight);

/** @hime5 effect-three.runtime.property-mixer.quaternion */
const QUATERNION_RULES: MixRules = {
  blend: slerpRegion,
  add: (base, next, weight) => {
    const { x, y, zz, ww } = quatMultiply(turnOf(base), turnOf(next));
    return slerpRegion(base, [x, y, zz, ww], weight);
  },
  identity: () => [ZERO, ZERO, ZERO, ONE],
};

const selectRegion = (base: Region, next: Region, weight: number): Region => {
  if (weight >= HALF) {
    return next;
  }
  return base;
};

/** @hime5 effect-three.runtime.property-mixer.select */
const SELECT_RULES: MixRules = {
  blend: selectRegion,
  add: selectRegion,
  identity: (original) => original,
};

const rulesFor = (kind: KeyframeTrackKind, size: number): MixRules => {
  if (kind === "boolean" || kind === "string") {
    return SELECT_RULES;
  }
  if (kind === "quaternion" && size === FOUR) {
    return QUATERNION_RULES;
  }
  return NUMERIC_RULES;
};

const storedValue = (value: BoundValue): BoundValue => {
  if (typeof value === "boolean") {
    return Number(value);
  }
  return value;
};

/** @hime5 effect-three.runtime.property-mixer.handle */
export interface PropertyMixer {
  readonly binding: PropertyBinding;
  readonly accumulate: (sample: Region, weight: number) => void;
  readonly accumulateAdditive: (sample: Region, weight: number) => void;
  readonly apply: () => void;
  readonly saveOriginalState: () => void;
  readonly restoreOriginalState: () => void;
}

class BufferedMixer implements PropertyMixer {
  public readonly binding: PropertyBinding;
  readonly #rules: MixRules;
  readonly #size: number;
  #previous: Region = [];
  #current: Region = [];
  #original: Region = [];
  #additive: Region = [];
  #weight = ZERO;
  #additiveWeight = ZERO;

  public constructor(binding: PropertyBinding, kind: KeyframeTrackKind, size: number) {
    this.binding = binding;
    this.#size = size;
    this.#rules = rulesFor(kind, size);
  }

  public accumulate(sample: Region, weight: number): void {
    const isFirst = this.#weight === ZERO;
    this.#weight += weight;
    if (isFirst) {
      this.#current = sample;
      return;
    }
    this.#current = this.#rules.blend(this.#current, sample, weight / this.#weight);
  }

  public accumulateAdditive(sample: Region, weight: number): void {
    if (this.#additiveWeight === ZERO) {
      this.#additive = this.#rules.identity(this.#original);
    }
    this.#additive = this.#rules.add(this.#additive, sample, weight);
    this.#additiveWeight += weight;
  }

  #mixed(): Region {
    let mixed = this.#current;
    if (this.#weight < ONE) {
      mixed = this.#rules.blend(mixed, this.#original, ONE - this.#weight);
    }
    if (this.#additiveWeight > ZERO) {
      mixed = this.#rules.add(mixed, this.#additive, ONE);
    }
    return mixed;
  }

  public apply(): void {
    const mixed = this.#mixed();
    const isChanged = pipe(
      mixed,
      EffArray.some((value, index) => value !== this.#previous[index]),
    );
    if (isChanged) {
      this.binding.setValue(mixed);
    }
    this.#weight = ZERO;
    this.#additiveWeight = ZERO;
    this.#current = this.#previous;
    this.#previous = mixed;
  }

  public saveOriginalState(): void {
    const values = this.binding.getValue();
    this.#original = EffArray.makeBy(this.#size, (index) => storedValue(values[index] ?? ZERO));
    this.#previous = this.#original;
    this.#current = this.#original;
    this.#weight = ZERO;
    this.#additiveWeight = ZERO;
  }

  public restoreOriginalState(): void {
    this.binding.setValue(this.#original);
  }
}

export const createPropertyMixer = (
  binding: PropertyBinding,
  kind: KeyframeTrackKind,
  size: number,
): PropertyMixer => new BufferedMixer(binding, kind, size);
