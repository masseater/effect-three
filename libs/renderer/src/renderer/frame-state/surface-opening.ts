import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { ClearParts } from "#/renderer/contract.ts";
import { targetOwner } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle, RgbColor } from "#/types.ts";

import { createDrawnOutputs } from "./drawn-outputs.ts";
import type { DrawnOutputs } from "./drawn-outputs.ts";

/** @hime5 effect-three.renderer.surface-opening.opening */
export interface SurfaceOpening {
  readonly rgba: readonly [number, number, number, number];
  readonly colors: ReturnType<DrawnOutputs["clearColors"]>;
  readonly depth: number;
  readonly stencil: number;
  readonly parts: ClearParts;
}

/** @hime5 effect-three.renderer.surface-opening.clearing */
export interface Clearing {
  readonly isTransparent: boolean;
  readonly getParts: () => ClearParts;
  readonly setParts: (parts: ClearParts) => void;
  readonly setDepth: (depth: number) => void;
  readonly setStencil: (stencil: number) => void;
  readonly setColor: (color: RgbColor, alpha: number) => void;
  readonly open: (
    target: Option.Option<RenderTargetHandle>,
    given?: Readonly<{ clearColor?: RgbColor; clearAlpha?: number; clearsAlways?: boolean }>,
  ) => SurfaceOpening;
}

/** @hime5 effect-three.renderer.surface-opening.every-part */
export const EVERY_PART: ClearParts = { color: true, depth: true, stencil: true };

/** @hime5 effect-three.renderer.surface-opening.no-part */
const NO_PART: ClearParts = { color: false, depth: false, stencil: false };

export const resumeSurface = (opening: SurfaceOpening): SurfaceOpening => ({
  ...opening,
  parts: NO_PART,
});

const makeDepthLedger = (): ((target: Option.Option<RenderTargetHandle>) => boolean) => {
  const settled = new WeakMap<object, number>();
  return (target) => {
    if (Option.isNone(target)) {
      return false;
    }
    const { version } = target.value;
    const owner = targetOwner(target.value);
    const isFresh = settled.get(owner) !== version;
    settled.set(owner, version);
    return isFresh;
  };
};

/** @hime5 effect-three.renderer.surface-opening.canvas-traits */
interface CanvasTraits {
  readonly isTransparent: boolean;
  readonly premultiplies: boolean;
}

const startAlpha = ({ isTransparent }: CanvasTraits): number => {
  if (isTransparent) {
    return NOTHING;
  }
  return WHOLE;
};

const colorScale = ({ premultiplies }: CanvasTraits, alpha: number): number => {
  if (premultiplies) {
    return alpha;
  }
  return WHOLE;
};

const partsFor = (parts: ClearParts, clearsAlways = false): ClearParts => {
  if (clearsAlways && parts.isPaused === true) {
    return EVERY_PART;
  }
  return parts;
};

export const createClearing = (
  canvas: CanvasTraits,
  outputs: Pick<DrawnOutputs, "clearColors"> = createDrawnOutputs(),
): Clearing => {
  const isFresh = makeDepthLedger();
  let parts = EVERY_PART;
  let depth: number = WHOLE;
  let stencil: number = NOTHING;
  let color: RgbColor = { red: 0, green: 0, blue: 0 };
  let alpha = startAlpha(canvas);
  const alphaFor = (given?: RgbColor): number => {
    if (Predicate.isUndefined(given)) {
      return alpha;
    }
    return WHOLE;
  };
  return {
    isTransparent: canvas.isTransparent,
    getParts: () => parts,
    setParts: (next): void => {
      parts = next;
    },
    setDepth: (next): void => {
      depth = next;
    },
    setStencil: (next): void => {
      stencil = next;
    },
    setColor: (next, nextAlpha): void => {
      color = next;
      alpha = nextAlpha;
    },
    open: (target, given = {}): SurfaceOpening => {
      const { red, green, blue } = given.clearColor ?? color;
      const clearAlpha = given.clearAlpha ?? alphaFor(given.clearColor);
      const scale = colorScale(canvas, clearAlpha);
      const chosen = partsFor(parts, given.clearsAlways);
      const rgba = [red * scale, green * scale, blue * scale, clearAlpha] as const;
      return {
        rgba,
        colors: outputs.clearColors(target, rgba),
        depth,
        stencil,
        parts: { ...chosen, depth: isFresh(target) || chosen.depth },
      };
    },
  };
};
