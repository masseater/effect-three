import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";

import type { UvPlacement } from "#/textures/uv-matrix.ts";

/** @hime5 effect-three.textures.fit.way */
type TextureFit = "contain" | "cover" | "fill";

/** @hime5 effect-three.textures.fit.frame */
interface FitFrame {
  readonly fit: TextureFit;
  readonly aspect: number;
}

/** @hime5 effect-three.textures.fit.picture */
interface FitPicture {
  readonly width: number;
  readonly height: number;
}

type Placement = Pick<UvPlacement, "repeat" | "offset">;

/** @hime5 effect-three.textures.fit.untouched */
const UNTOUCHED: Placement = { repeat: { x: 1, y: 1 }, offset: { x: 0, y: 0 } };

const centered = (repeat: UvPlacement["repeat"]): Placement => ({
  repeat,
  offset: { x: (WHOLE - repeat.x) * MIDPOINT, y: (WHOLE - repeat.y) * MIDPOINT },
});

const pictureAspect = ({ width, height }: FitPicture): number => {
  if (width === NOTHING) {
    return WHOLE;
  }
  return width / height;
};

export const fitTexture = (picture: FitPicture, { fit, aspect }: FitFrame): Placement => {
  const own = pictureAspect(picture);
  if (fit === "fill") {
    return UNTOUCHED;
  }
  if (own > aspect === (fit === "contain")) {
    return centered({ x: 1, y: own / aspect });
  }
  return centered({ x: aspect / own, y: 1 });
};
