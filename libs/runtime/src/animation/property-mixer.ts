import { quatMultiply, slerpComponents } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import type { KeyframeTrackKind } from "./contract.ts";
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

const numberAt = (region: Region, index: number): number => Number(region[index] ?? NOTHING);

const mapRegion = (region: Region, combine: (value: number, index: number) => number): Region =>
  EffArray.map((value: BoundValue, index) => combine(Number(value), index))(region);

/** @hime5 effect-three.runtime.property-mixer.numeric */
const NUMERIC_RULES: MixRules = {
  blend: (base, next, weight) =>
    mapRegion(base, (value, index) => value * (WHOLE - weight) + numberAt(next, index) * weight),
  add: (base, next, weight) =>
    mapRegion(base, (value, index) => value + numberAt(next, index) * weight),
  identity: (original) => mapRegion(original, () => NOTHING),
};

const turnOf = (region: Region): Parameters<typeof quatMultiply>[0] => {
  const [x = NOTHING, y = NOTHING, zz = NOTHING, ww = NOTHING] = EffArray.map(Number)(region);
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
  identity: () => [NOTHING, NOTHING, NOTHING, WHOLE],
};

const selectRegion = (base: Region, next: Region, weight: number): Region => {
  if (weight >= MIDPOINT) {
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
  if (kind === "quaternion" && size === VEC4_SIZE) {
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
  #weight = NOTHING;
  #additiveWeight = NOTHING;

  public constructor(binding: PropertyBinding, kind: KeyframeTrackKind, size: number) {
    this.binding = binding;
    this.#size = size;
    this.#rules = rulesFor(kind, size);
  }

  public accumulate(sample: Region, weight: number): void {
    const isFirst = this.#weight === NOTHING;
    this.#weight += weight;
    if (isFirst) {
      this.#current = sample;
      return;
    }
    this.#current = this.#rules.blend(this.#current, sample, weight / this.#weight);
  }

  public accumulateAdditive(sample: Region, weight: number): void {
    if (this.#additiveWeight === NOTHING) {
      this.#additive = this.#rules.identity(this.#original);
    }
    this.#additive = this.#rules.add(this.#additive, sample, weight);
    this.#additiveWeight += weight;
  }

  #mixed(): Region {
    let mixed = this.#current;
    if (this.#weight < WHOLE) {
      mixed = this.#rules.blend(mixed, this.#original, WHOLE - this.#weight);
    }
    if (this.#additiveWeight > NOTHING) {
      mixed = this.#rules.add(mixed, this.#additive, WHOLE);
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
    this.#weight = NOTHING;
    this.#additiveWeight = NOTHING;
    this.#current = this.#previous;
    this.#previous = mixed;
  }

  public saveOriginalState(): void {
    const values = this.binding.getValue();
    this.#original = EffArray.makeBy(this.#size, (index) => storedValue(values[index] ?? NOTHING));
    this.#previous = this.#original;
    this.#current = this.#original;
    this.#weight = NOTHING;
    this.#additiveWeight = NOTHING;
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
