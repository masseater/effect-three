import { BYTE_MOD, HEX_RADIX, NOTHING, PAIR_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, String as EffString } from "effect";

import { euclideanModulo, lerp, smootherstep } from "#/math/utils.ts";
import { vec3 } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.improved-noise.permutation-digits */
const PERMUTATION_DIGITS =
  "97a0895b5a0f830dc95f6035c2e907e18c24671e458e086325f0150a17be0694" +
  "f778ea4b001ac53e5efcdbcb75230b2039b12158ed953857ae147d88aba844af" +
  "4aa547868b301ba64d929ee7536fe57a3cd385e6dc695c29372ef528f4668f36" +
  "41193fa101d85049d14c84bbd05912a9c8c4878274bc9f56a4646dc6adba0340" +
  "34d9e2fa7c7b05ca2693767eff5255d4cfce3be32f103a11b6bd1c2adfb7aad5" +
  "77f898022c9aa346dd99659ba72bac09811627fd13626c6e4f71e0e8b2b97068" +
  "daf661e4fb22f2c1eed2900cbfb3a2f1513391ebf90eef6b31c0d61fb5c76a9d" +
  "b854ccb07379322d7f0496fe8aeccd5dde72431d1848f38d80c34e42d73d9cb4";

/** @hime5 effect-three.math.improved-noise.permutation */
const PERMUTATION = Uint8Array.from(
  EffArray.makeBy(BYTE_MOD, (index) => index * PAIR_SIZE),
  (start) =>
    Number.parseInt(EffString.slice(start, start + PAIR_SIZE)(PERMUTATION_DIGITS), HEX_RADIX),
);

/** @hime5 effect-three.math.improved-noise.gradient-cases */
const GRADIENT = { cases: 16, alongX: 8, acrossY: 4, lowX: 12, highX: 14 };

const permute = (index: number): number => PERMUTATION[index % BYTE_MOD] ?? NOTHING;

const firstPart = (kind: number, { x, y }: Vec3): number => {
  if (kind < GRADIENT.alongX) {
    return x;
  }
  return y;
};

const secondPart = (kind: number, { x, y, zz }: Vec3): number => {
  if (kind < GRADIENT.acrossY) {
    return y;
  }
  if (kind === GRADIENT.lowX || kind === GRADIENT.highX) {
    return x;
  }
  return zz;
};

const signed = (value: number, bit: number): number => {
  if (bit === NOTHING) {
    return value;
  }
  return -value;
};

const gradient = (hash: number, offset: Vec3): number => {
  const kind = hash % GRADIENT.cases;
  return (
    signed(firstPart(kind, offset), kind % PAIR_SIZE) +
    signed(secondPart(kind, offset), Math.floor(kind / PAIR_SIZE) % PAIR_SIZE)
  );
};

const fade = (fraction: number): number => smootherstep(fraction, NOTHING, WHOLE);

export const improvedNoise = (x: number, y: number, zz: number): number => {
  const cell = {
    x: euclideanModulo(Math.floor(x), BYTE_MOD),
    y: euclideanModulo(Math.floor(y), BYTE_MOD),
    zz: euclideanModulo(Math.floor(zz), BYTE_MOD),
  };
  const inside = vec3(x - Math.floor(x), y - Math.floor(y), zz - Math.floor(zz));
  const corner = (right: number, up: number, deep: number): number => {
    const column = permute(cell.x + right) + cell.y + up;
    const hash = permute(permute(column) + cell.zz + deep);
    return gradient(hash, vec3(inside.x - right, inside.y - up, inside.zz - deep));
  };
  const row = (up: number, deep: number): number =>
    lerp(corner(NOTHING, up, deep), corner(WHOLE, up, deep), fade(inside.x));
  const sheet = (deep: number): number =>
    lerp(row(NOTHING, deep), row(WHOLE, deep), fade(inside.y));
  return lerp(sheet(NOTHING), sheet(WHOLE), fade(inside.zz));
};
