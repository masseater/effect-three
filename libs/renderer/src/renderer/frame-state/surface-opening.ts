import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import type { ClearParts } from "#/renderer/contract.ts";
import { targetOwner } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle, RgbColor } from "#/types.ts";

/** @hime5 effect-three.renderer.surface-opening.opening */
export interface SurfaceOpening {
  readonly rgba: readonly [number, number, number, number];
  readonly depth: number;
  readonly stencil: number;
  readonly parts: ClearParts;
}

/** @hime5 effect-three.renderer.surface-opening.clearing */
export interface Clearing {
  readonly getParts: () => ClearParts;
  readonly setParts: (parts: ClearParts) => void;
  readonly setDepth: (depth: number) => void;
  readonly setStencil: (stencil: number) => void;
  readonly setColor: (color: RgbColor, alpha: number) => void;
  readonly open: (
    target: Option.Option<RenderTargetHandle>,
    given?: Readonly<{ clearColor?: RgbColor; clearAlpha?: number }>,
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

export const createClearing = (): Clearing => {
  const isFresh = makeDepthLedger();
  let parts = EVERY_PART;
  let depth: number = WHOLE;
  let stencil: number = NOTHING;
  let color: RgbColor = { red: 0, green: 0, blue: 0 };
  let alpha: number = WHOLE;
  return {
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
    open: (target, { clearColor = color, clearAlpha = alpha } = {}): SurfaceOpening => {
      const { red, green, blue } = clearColor;
      return {
        rgba: [red, green, blue, clearAlpha],
        depth,
        stencil,
        parts: { ...parts, depth: isFresh(target) || parts.depth },
      };
    },
  };
};
