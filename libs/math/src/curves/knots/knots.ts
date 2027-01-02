import { MIDPOINT } from "@effect-three/numbers";

import type { Curve } from "#/curves/curve-types.ts";
import { spatialCurve } from "#/curves/formula-curve.ts";
import type { Vec3 } from "#/types.ts";

import { powerPoint, ringPoint, wavePoint } from "./harmonics.ts";
import type { AxisPowers, AxisWaves, WoundRing } from "./harmonics.ts";

/** @hime5 effect-three.curves.knots.scales */
const KNOT_SCALE = {
  granny: 20,
  heart: 5,
  viviani: 70,
  torus: 10,
  decorated: 40,
  polynomial: 10,
  figureEight: 1,
};

/** @hime5 effect-three.curves.knots.granny */
const GRANNY: AxisWaves = {
  x: [
    { times: 1, cosine: -0.22, sine: -1.28 },
    { times: 3, cosine: -0.44, sine: -0.78 },
  ],
  y: [
    { times: 2, cosine: -0.1, sine: -0.27 },
    { times: 4, cosine: 0.38, sine: 0.46 },
  ],
  zz: [{ times: 3, cosine: 0.7, sine: -0.4 }],
};

/** @hime5 effect-three.curves.knots.heart */
const HEART: AxisWaves = {
  x: [
    { times: 1, sine: 12 },
    { times: 3, sine: -4 },
  ],
  y: [
    { times: 1, cosine: 13 },
    { times: 2, cosine: -5 },
    { times: 3, cosine: -2 },
    { times: 4, cosine: -1 },
  ],
  zz: [],
};

/** @hime5 effect-three.curves.knots.viviani */
const VIVIANI: AxisWaves = {
  x: [
    { times: 0, cosine: 1 },
    { times: 2, cosine: 1 },
  ],
  y: [{ times: 2, sine: 1 }],
  zz: [{ times: 1, sine: 2 }],
};

/** @hime5 effect-three.curves.knots.loop */
const LOOP: AxisWaves = {
  x: [{ times: 1, sine: 50 }],
  y: [
    { times: 0, cosine: 25 },
    { times: 1, cosine: 10 },
    { times: 2, cosine: 25 },
  ],
  zz: [
    { times: 1, sine: 10 },
    { times: 2, sine: 25 },
  ],
};

/** @hime5 effect-three.curves.knots.helix */
const HELIX: AxisWaves = {
  x: [{ times: 5, cosine: 30 }],
  y: [{ times: 5, sine: 30 }],
  zz: [],
};

/** @hime5 effect-three.curves.knots.helix-height */
const HELIX_HEIGHT = 150;

/** @hime5 effect-three.curves.knots.trefoil */
const TREFOIL: WoundRing = {
  turns: 2,
  radius: [
    { times: 0, cosine: 2 },
    { times: 3, cosine: 1 },
  ],
  lift: [{ times: 3, sine: 1 }],
};

/** @hime5 effect-three.curves.knots.torus */
const TORUS: WoundRing = {
  turns: 3,
  radius: [
    { times: 0, cosine: 2 },
    { times: 4, cosine: 1 },
  ],
  lift: [{ times: 4, sine: 1 }],
};

/** @hime5 effect-three.curves.knots.cinquefoil */
const CINQUEFOIL: WoundRing = {
  turns: 2,
  radius: [
    { times: 0, cosine: 2 },
    { times: 5, cosine: 1 },
  ],
  lift: [{ times: 5, sine: 1 }],
};

/** @hime5 effect-three.curves.knots.decorated-4a */
const DECORATED_4A: WoundRing = {
  turns: 2,
  radius: [
    { times: 0, cosine: 1 },
    { times: 5, cosine: 0.6 },
    { times: 10, cosine: 0.45 },
  ],
  lift: [{ times: 5, sine: 0.35 }],
};

/** @hime5 effect-three.curves.knots.decorated-4b */
const DECORATED_4B: WoundRing = {
  turns: 2,
  radius: [
    { times: 0, cosine: 1 },
    { times: 3, cosine: 0.45 },
    { times: 9, cosine: 0.4 },
  ],
  lift: [{ times: 9, sine: 0.2 }],
};

/** @hime5 effect-three.curves.knots.decorated-5a */
const DECORATED_5A: WoundRing = {
  turns: 3,
  radius: [
    { times: 0, cosine: 1 },
    { times: 5, cosine: 0.3 },
    { times: 10, cosine: 0.5 },
  ],
  lift: [{ times: 20, sine: 0.2 }],
};

/** @hime5 effect-three.curves.knots.decorated-5c */
const DECORATED_5C: WoundRing = {
  turns: 4,
  radius: [
    { times: 0, cosine: 1 },
    { times: 5, cosine: 0.5 },
    { times: 20, cosine: 0.2 },
  ],
  lift: [{ times: 15, sine: 0.35 }],
};

/** @hime5 effect-three.curves.knots.trefoil-polynomial */
const TREFOIL_POLYNOMIAL: AxisPowers = {
  from: -2,
  span: 4,
  x: [
    { power: 1, gain: -3 },
    { power: 3, gain: 1 },
  ],
  y: [
    { power: 2, gain: -4 },
    { power: 4, gain: 1 },
  ],
  zz: [
    { power: 1, gain: -2 },
    { power: 5, gain: 0.2 },
  ],
};

/** @hime5 effect-three.curves.knots.figure-eight-polynomial */
const FIGURE_EIGHT_POLYNOMIAL: AxisPowers = {
  from: -4,
  span: 8,
  x: [
    { power: 1, gain: 28 },
    { power: 3, gain: -6.8 },
    { power: 5, gain: 0.4 },
  ],
  y: [
    { power: 2, gain: -13 },
    { power: 4, gain: 1 },
  ],
  zz: [
    { power: 1, gain: -43.2 },
    { power: 3, gain: 19.2 },
    { power: 5, gain: -2.5 },
    { power: 7, gain: 0.1 },
  ],
};

const windRing = (ring: WoundRing, scale: number): Curve<Vec3> =>
  spatialCurve((param) => ringPoint(ring, param, scale));

export const grannyKnot = (): Curve<Vec3> =>
  spatialCurve((param) => wavePoint(GRANNY, param, KNOT_SCALE.granny));

export const heartCurve = (scale: number = KNOT_SCALE.heart): Curve<Vec3> =>
  spatialCurve((param) => wavePoint(HEART, param, scale));

export const vivianiCurve = (scale: number = KNOT_SCALE.viviani): Curve<Vec3> =>
  spatialCurve((param) => wavePoint(VIVIANI, param, scale * MIDPOINT));

export const knotCurve = (): Curve<Vec3> => spatialCurve((param) => wavePoint(LOOP, param));

export const helixCurve = (): Curve<Vec3> =>
  spatialCurve((param) => ({ ...wavePoint(HELIX, param), zz: HELIX_HEIGHT * param }));

export const trefoilKnot = (scale: number = KNOT_SCALE.torus): Curve<Vec3> =>
  windRing(TREFOIL, scale);

export const torusKnot = (scale: number = KNOT_SCALE.torus): Curve<Vec3> => windRing(TORUS, scale);

export const cinquefoilKnot = (scale: number = KNOT_SCALE.torus): Curve<Vec3> =>
  windRing(CINQUEFOIL, scale);

export const decoratedTorusKnot4a = (scale: number = KNOT_SCALE.decorated): Curve<Vec3> =>
  windRing(DECORATED_4A, scale);

export const decoratedTorusKnot4b = (scale: number = KNOT_SCALE.decorated): Curve<Vec3> =>
  windRing(DECORATED_4B, scale);

export const decoratedTorusKnot5a = (scale: number = KNOT_SCALE.decorated): Curve<Vec3> =>
  windRing(DECORATED_5A, scale);

export const decoratedTorusKnot5c = (scale: number = KNOT_SCALE.decorated): Curve<Vec3> =>
  windRing(DECORATED_5C, scale);

export const trefoilPolynomialKnot = (scale: number = KNOT_SCALE.polynomial): Curve<Vec3> =>
  spatialCurve((param) => powerPoint(TREFOIL_POLYNOMIAL, param, scale));

export const figureEightPolynomialKnot = (scale: number = KNOT_SCALE.figureEight): Curve<Vec3> =>
  spatialCurve((param) => powerPoint(FIGURE_EIGHT_POLYNOMIAL, param, scale));
