/** @hime5 effect-three.pixel-match.post-view.view */
export const VIEW = {
  fov: 50,
  near: 0.5,
  far: 20,
  eye: { x: 1.5, y: 1.8, zz: 3 },
  floor: { width: 3, height: 0.2, depth: 3, y: -0.6 },
  ball: { radius: 0.6, x: 0.4, widthSegments: 32, heightSegments: 16 },
} as const;

/** @hime5 effect-three.pixel-match.post-view.image */
export const IMAGE = {
  tilt: 0.37,
  edge: 0.55,
  bright: 3,
  ring: 0.3,
  exposure: 1.4,
  alpha: 0.6,
} as const;

/** @hime5 effect-three.pixel-match.post-view.glow */
export const GLOW = { strength: 0.8, radius: 0.34, threshold: 1.35 } as const;

/** @hime5 effect-three.pixel-match.post-view.shade */
export const SHADE = { radius: 0.9, thickness: 0.7, scale: 1.3, samples: 32 } as const;

/** @hime5 effect-three.pixel-match.post-view.shade-options */
export interface ShadeOptions {
  readonly samples: number;
  readonly resolutionScale: number;
}
