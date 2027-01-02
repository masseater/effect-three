import { vec3 } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, TWICE, TWO_PI, WHOLE } from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.surfaces.klein */
const KLEIN = { reach: 3, height: 8 } as const;

/** @hime5 effect-three.geometry.surfaces.mobius-radius */
const MOBIUS_RADIUS = 2;

/** @hime5 effect-three.geometry.surfaces.mobius-ring */
const MOBIUS_RING = { major: 2.25, thick: 0.125, wide: 0.65 } as const;

export const kleinSurface = (across: number, down: number): Vec3 => {
  const turn = down * Math.PI * TWICE;
  const tube = across * TWO_PI;
  const radius = TWICE * (WHOLE - Math.cos(turn) * MIDPOINT);
  const spine = KLEIN.reach * Math.cos(turn) * (WHOLE + Math.sin(turn));
  const y = -radius * Math.sin(tube);
  if (turn < Math.PI) {
    return vec3(
      spine + radius * Math.cos(turn) * Math.cos(tube),
      y,
      -KLEIN.height * Math.sin(turn) - radius * Math.sin(turn) * Math.cos(tube),
    );
  }
  return vec3(spine + radius * Math.cos(tube + Math.PI), y, -KLEIN.height * Math.sin(turn));
};

export const planeSurface = (across: number, down: number): Vec3 => vec3(across, NOTHING, down);

export const mobiusSurface = (across: number, down: number): Vec3 => {
  const offset = across - MIDPOINT;
  const turn = TWO_PI * down;
  const reach = MOBIUS_RADIUS + offset * Math.cos(turn * MIDPOINT);
  return vec3(Math.cos(turn) * reach, Math.sin(turn) * reach, offset * Math.sin(turn * MIDPOINT));
};

export const mobius3dSurface = (across: number, down: number): Vec3 => {
  const turn = across * Math.PI * TWICE;
  const tube = down * TWO_PI;
  const twist = turn * MIDPOINT;
  const { major, thick, wide } = MOBIUS_RING;
  const reach =
    major + thick * Math.cos(tube) * Math.cos(twist) - wide * Math.sin(tube) * Math.sin(twist);
  return vec3(
    reach * Math.cos(turn),
    reach * Math.sin(turn),
    thick * Math.cos(tube) * Math.sin(twist) + wide * Math.sin(tube) * Math.cos(twist),
  );
};
