import { WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";

import type { Color } from "#/math/color.ts";
import {
  color,
  colorConvertLinearToSrgb,
  colorFromCssHex,
  colorFromHex,
  colorToHex,
} from "#/math/color.ts";

/** @hime5 effect-three.math.mutable-color.input */
export type ColorInput = number | string | Color;

/** @hime5 effect-three.math.mutable-color.handle */
export interface MutableColor {
  red: number;
  green: number;
  blue: number;
  readonly set: (value: ColorInput) => MutableColor;
  readonly setRGB: (red: number, green: number, blue: number) => MutableColor;
  readonly setHex: (hex: number) => MutableColor;
  readonly setCssHex: (hexStr: string) => MutableColor;
  readonly copy: (source: Color) => MutableColor;
  readonly clone: () => MutableColor;
  readonly multiplyScalar: (scalar: number) => MutableColor;
  readonly lerp: (other: Color, alpha: number) => MutableColor;
  readonly convertLinearToSRGB: () => MutableColor;
  readonly getHex: () => number;
  readonly equals: (other: Color) => boolean;
  readonly toImmutable: () => Color;
  readonly fromImmutable: (source: Color) => MutableColor;
}

class MutableColorImpl implements MutableColor {
  public red: number;
  public green: number;
  public blue: number;

  public constructor(initial?: ColorInput) {
    this.red = WHOLE;
    this.green = WHOLE;
    this.blue = WHOLE;
    if (Predicate.isNotUndefined(initial)) {
      this.set(initial);
    }
  }

  public set(value: ColorInput): MutableColor {
    if (typeof value === "number") {
      return this.setHex(value);
    }
    if (typeof value === "string") {
      return this.setCssHex(value);
    }
    return this.copy(value);
  }

  public setRGB(red: number, green: number, blue: number): MutableColor {
    this.red = red;
    this.green = green;
    this.blue = blue;
    return this;
  }

  public setHex(hex: number): MutableColor {
    return this.copy(colorFromHex(hex));
  }

  public setCssHex(hexStr: string): MutableColor {
    return this.copy(colorFromCssHex(hexStr));
  }

  public copy(source: Color): MutableColor {
    this.red = source.red;
    this.green = source.green;
    this.blue = source.blue;
    return this;
  }

  public clone(): MutableColor {
    return new MutableColorImpl(this);
  }

  public multiplyScalar(scalar: number): MutableColor {
    this.red *= scalar;
    this.green *= scalar;
    this.blue *= scalar;
    return this;
  }

  public lerp(other: Color, alpha: number): MutableColor {
    this.red += (other.red - this.red) * alpha;
    this.green += (other.green - this.green) * alpha;
    this.blue += (other.blue - this.blue) * alpha;
    return this;
  }

  public convertLinearToSRGB(): MutableColor {
    return this.copy(colorConvertLinearToSrgb(this));
  }

  public getHex(): number {
    return colorToHex(this);
  }

  public equals(other: Color): boolean {
    return this.red === other.red && this.green === other.green && this.blue === other.blue;
  }

  public toImmutable(): Color {
    return color(this.red, this.green, this.blue);
  }

  public fromImmutable(source: Color): MutableColor {
    return this.copy(source);
  }
}

export const createColor = (initial?: ColorInput): MutableColor => new MutableColorImpl(initial);
