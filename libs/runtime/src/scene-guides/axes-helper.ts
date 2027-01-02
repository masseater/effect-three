import { vec3 } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { HelperLines } from "./helper-lines.ts";
import { colorRows, helperGeometry, paintGeometry, plainLine, tintOf, writeRows } from "./parts.ts";
import type { HelperColor, LineHandle } from "./parts.ts";

/** @hime5 effect-three.helpers.axes.colors */
const AXIS_COLORS = [
  { red: 1, green: 0, blue: 0 },
  { red: 1, green: 0.6, blue: 0 },
  { red: 0, green: 1, blue: 0 },
  { red: 0.6, green: 1, blue: 0 },
  { red: 0, green: 0, blue: 1 },
  { red: 0, green: 0.6, blue: 1 },
];

/** @hime5 effect-three.helpers.axes.axis-colors */
interface AxisColors {
  readonly x: HelperColor;
  readonly y: HelperColor;
  readonly zz: HelperColor;
}

/** @hime5 effect-three.helpers.axes.handle */
interface AxesHelper extends LineHandle {
  readonly setColors: (colors: AxisColors) => AxesHelper;
}

class AxesHelperImpl extends HelperLines implements AxesHelper {
  public constructor(size: number) {
    const origin = vec3(NOTHING, NOTHING, NOTHING);
    const geometry = helperGeometry([
      origin,
      vec3(size, NOTHING, NOTHING),
      origin,
      vec3(NOTHING, size, NOTHING),
      origin,
      vec3(NOTHING, NOTHING, size),
    ]);
    paintGeometry(geometry, AXIS_COLORS);
    super("line-segments", geometry, plainLine({ vertexColors: true }));
  }

  public setColors(colors: AxisColors): this {
    const ends = EffArray.flatMap((color: HelperColor) => [tintOf(color), tintOf(color)])([
      colors.x,
      colors.y,
      colors.zz,
    ]);
    writeRows(this.geometry, "color", colorRows(ends));
    return this;
  }
}

export const createAxesHelper = (size = WHOLE): AxesHelper => new AxesHelperImpl(size);
