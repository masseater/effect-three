import { NOTHING, TWO_PI, WHOLE } from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.harmonics.wave */
export interface Wave {
  readonly times: number;
  readonly sine?: number;
  readonly cosine?: number;
}

/** @hime5 effect-three.curves.harmonics.axis-waves */
export interface AxisWaves {
  readonly x: readonly Wave[];
  readonly y: readonly Wave[];
  readonly zz: readonly Wave[];
}

/** @hime5 effect-three.curves.harmonics.ring */
export interface WoundRing {
  readonly turns: number;
  readonly radius: readonly Wave[];
  readonly lift: readonly Wave[];
}

/** @hime5 effect-three.curves.harmonics.power-term */
export interface PowerTerm {
  readonly power: number;
  readonly gain: number;
}

/** @hime5 effect-three.curves.harmonics.axis-powers */
export interface AxisPowers {
  readonly from: number;
  readonly span: number;
  readonly x: readonly PowerTerm[];
  readonly y: readonly PowerTerm[];
  readonly zz: readonly PowerTerm[];
}

const sumWaves = (waves: readonly Wave[], angle: number): number => {
  let total = 0;
  for (const { cosine = NOTHING, sine = NOTHING, times } of waves) {
    total += cosine * Math.cos(times * angle) + sine * Math.sin(times * angle);
  }
  return total;
};

const sumPowers = (terms: readonly PowerTerm[], base: number): number => {
  let total = 0;
  for (const { gain, power } of terms) {
    total += gain * base ** power;
  }
  return total;
};

export const wavePoint = (waves: AxisWaves, param: number, scale: number = WHOLE): Vec3 => {
  const angle = param * TWO_PI;
  return {
    x: sumWaves(waves.x, angle) * scale,
    y: sumWaves(waves.y, angle) * scale,
    zz: sumWaves(waves.zz, angle) * scale,
  };
};

export const ringPoint = (ring: WoundRing, param: number, scale: number): Vec3 => {
  const angle = param * TWO_PI;
  const radius = sumWaves(ring.radius, angle) * scale;
  return {
    x: Math.cos(ring.turns * angle) * radius,
    y: Math.sin(ring.turns * angle) * radius,
    zz: sumWaves(ring.lift, angle) * scale,
  };
};

export const powerPoint = (powers: AxisPowers, param: number, scale: number): Vec3 => {
  const base = powers.from + param * powers.span;
  return {
    x: sumPowers(powers.x, base) * scale,
    y: sumPowers(powers.y, base) * scale,
    zz: sumPowers(powers.zz, base) * scale,
  };
};
