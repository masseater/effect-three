import { Equal, Option, Record as EffRecord } from "effect";

import type { Vec2 } from "#/types.ts";

import { linearToSrgb, srgbToLinear } from "./color.ts";
import type { Color } from "./color.ts";

/** @hime5 effect-three.math.color-management.transfer */
export type ColorTransfer = "linear" | "srgb";

/** @hime5 effect-three.math.color-management.channels */
interface PerChannel<TEntry> {
  readonly red: TEntry;
  readonly green: TEntry;
  readonly blue: TEntry;
}

/** @hime5 effect-three.math.color-management.space */
export interface ColorSpaceDefinition {
  readonly primaries: PerChannel<Vec2>;
  readonly whitePoint: Vec2;
  readonly transfer: ColorTransfer;
  readonly toXyz: PerChannel<Color>;
  readonly fromXyz: PerChannel<Color>;
  readonly luminanceCoefficients: Color;
  readonly toneMappingMode?: string;
}

/** @hime5 effect-three.math.color-management.rec709 */
const REC709 = {
  primaries: {
    red: { x: 0.64, y: 0.33 },
    green: { x: 0.3, y: 0.6 },
    blue: { x: 0.15, y: 0.06 },
  },
  whitePoint: { x: 0.3127, y: 0.329 },
  toXyz: {
    red: { red: 0.4123908, green: 0.3575843, blue: 0.1804808 },
    green: { red: 0.212639, green: 0.7151687, blue: 0.0721923 },
    blue: { red: 0.0193308, green: 0.1191948, blue: 0.9505322 },
  },
  fromXyz: {
    red: { red: 3.2409699, green: -1.5373832, blue: -0.4986108 },
    green: { red: -0.9692436, green: 1.8759675, blue: 0.0415551 },
    blue: { red: 0.0556301, green: -0.203977, blue: 1.0569715 },
  },
  luminanceCoefficients: { red: 0.2126, green: 0.7152, blue: 0.0722 },
} as const;

/** @hime5 effect-three.math.color-management.known-spaces */
const KNOWN_SPACES: Readonly<Record<string, ColorSpaceDefinition>> = {
  "linear-srgb": { ...REC709, transfer: "linear" },
  srgb: { ...REC709, transfer: "srgb" },
};

const mixRow = (row: Color, value: Color): number =>
  row.red * value.red + row.green * value.green + row.blue * value.blue;

const mixChannels = (matrix: PerChannel<Color>, value: Color): Color => ({
  red: mixRow(matrix.red, value),
  green: mixRow(matrix.green, value),
  blue: mixRow(matrix.blue, value),
});

const curveChannels = (curve: (channel: number) => number, value: Color): Color => ({
  red: curve(value.red),
  green: curve(value.green),
  blue: curve(value.blue),
});

const openTransfer = ({ transfer }: ColorSpaceDefinition, value: Color): Color => {
  if (transfer === "srgb") {
    return curveChannels(srgbToLinear, value);
  }
  return value;
};

const closeTransfer = ({ transfer }: ColorSpaceDefinition, value: Color): Color => {
  if (transfer === "srgb") {
    return curveChannels(linearToSrgb, value);
  }
  return value;
};

const convertBetween = (
  value: Color,
  source: ColorSpaceDefinition,
  target: ColorSpaceDefinition,
): Color => {
  const light = openTransfer(source, value);
  if (Equal.equals(source.primaries, target.primaries)) {
    return closeTransfer(target, light);
  }
  return closeTransfer(target, mixChannels(target.fromXyz, mixChannels(source.toXyz, light)));
};

/** @hime5 effect-three.math.color-management.manager */
export interface ColorManagement {
  enabled: boolean;
  workingColorSpace: string;
  readonly define: (spaces: Readonly<Record<string, ColorSpaceDefinition>>) => void;
  readonly convert: (value: Color, source: string, target: string) => Color;
  readonly workingToColorSpace: (value: Color, target: string) => Color;
  readonly colorSpaceToWorking: (value: Color, source: string) => Color;
  readonly getPrimaries: (space: string) => Option.Option<ColorSpaceDefinition["primaries"]>;
  readonly getTransfer: (space: string) => ColorTransfer;
  readonly getToneMappingMode: (space: string) => string;
  readonly getLuminanceCoefficients: (space?: string) => Option.Option<Color>;
}

class ColorSpaces implements ColorManagement {
  public enabled = true;
  public workingColorSpace = "linear-srgb";
  readonly #spaces = new Map<string, ColorSpaceDefinition>(EffRecord.toEntries(KNOWN_SPACES));

  #find(space: string): Option.Option<ColorSpaceDefinition> {
    return Option.fromUndefinedOr(this.#spaces.get(space));
  }

  public define(spaces: Readonly<Record<string, ColorSpaceDefinition>>): void {
    for (const [name, space] of EffRecord.toEntries(spaces)) {
      this.#spaces.set(name, space);
    }
  }

  public convert(value: Color, source: string, target: string): Color {
    const pair = Option.all([this.#find(source), this.#find(target)]);
    if (!this.enabled || source === target || Option.isNone(pair)) {
      return value;
    }
    const [from, to] = pair.value;
    return convertBetween(value, from, to);
  }

  public workingToColorSpace(value: Color, target: string): Color {
    return this.convert(value, this.workingColorSpace, target);
  }

  public colorSpaceToWorking(value: Color, source: string): Color {
    return this.convert(value, source, this.workingColorSpace);
  }

  public getPrimaries(space: string): Option.Option<ColorSpaceDefinition["primaries"]> {
    return Option.map(this.#find(space), ({ primaries }) => primaries);
  }

  public getTransfer(space: string): ColorTransfer {
    return Option.match(this.#find(space), {
      onNone: () => "linear",
      onSome: ({ transfer }) => transfer,
    });
  }

  public getToneMappingMode(space: string): string {
    return Option.match(this.#find(space), {
      onNone: () => "standard",
      onSome: ({ toneMappingMode = "standard" }) => toneMappingMode,
    });
  }

  public getLuminanceCoefficients(space = this.workingColorSpace): Option.Option<Color> {
    return Option.map(this.#find(space), ({ luminanceCoefficients }) => luminanceCoefficients);
  }
}

export const createColorManagement = (): ColorManagement => new ColorSpaces();
