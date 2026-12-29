import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import type { LayersSource, MutableLayers } from "#/types.ts";

/** @hime5 effect-three.scene.mutable-layers.max-bits */
const MAX_LAYER_BITS = 32;

const isValidChannel = (channel: number): boolean =>
  Number.isInteger(channel) &&
  EffNumber.between(channel, { minimum: ZERO, maximum: MAX_LAYER_BITS - ONE });

const bitInMask = (mask: number, bit: number): boolean =>
  Math.floor(mask / TWO ** bit) % TWO !== ZERO;

const makeEmptyBits = (): boolean[] => {
  const bits: boolean[] = [];
  for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
    bits.push(false);
  }
  return bits;
};

class MutableLayersImpl implements MutableLayers {
  readonly #bits: boolean[];

  public constructor(initialChannel: number) {
    this.#bits = makeEmptyBits();
    if (isValidChannel(initialChannel)) {
      this.#bits[initialChannel] = true;
    }
  }

  public get mask(): number {
    let total = ZERO;
    for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
      if (this.#bits[bit] === true) {
        total += TWO ** bit;
      }
    }
    return total;
  }

  public set mask(value: number) {
    const normalized = Math.max(ZERO, Math.floor(value));
    for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
      this.#bits[bit] = bitInMask(normalized, bit);
    }
  }

  public set(channel: number): MutableLayers {
    this.disableAll();
    if (isValidChannel(channel)) {
      this.#bits[channel] = true;
    }
    return this;
  }

  public enable(channel: number): MutableLayers {
    if (isValidChannel(channel)) {
      this.#bits[channel] = true;
    }
    return this;
  }

  public disable(channel: number): MutableLayers {
    if (isValidChannel(channel)) {
      this.#bits[channel] = false;
    }
    return this;
  }

  public toggle(channel: number): MutableLayers {
    if (isValidChannel(channel)) {
      this.#bits[channel] = !(this.#bits[channel] === true);
    }
    return this;
  }

  public enableAll(): MutableLayers {
    for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
      this.#bits[bit] = true;
    }
    return this;
  }

  public disableAll(): MutableLayers {
    for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
      this.#bits[bit] = false;
    }
    return this;
  }

  public isEnabled(channel: number): boolean {
    if (!isValidChannel(channel)) {
      return false;
    }
    return this.#bits[channel] === true;
  }

  public test(other: LayersSource): boolean {
    const otherMask = Math.max(ZERO, Math.floor(other.mask));
    for (let bit = ZERO; bit < MAX_LAYER_BITS; bit += ONE) {
      if (this.#bits[bit] === true && bitInMask(otherMask, bit)) {
        return true;
      }
    }
    return false;
  }
}

export const createLayers = (initialChannel = ZERO): MutableLayers =>
  new MutableLayersImpl(initialChannel);
