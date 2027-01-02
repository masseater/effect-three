import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { vec3 } from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.gosper.rules */
const GROWTH: ReadonlyMap<string, string> = new Map([
  ["A", "A+BF++BF-FA--FAFA-BF+"],
  ["B", "-FA+BFBF++BF+FA--FA-B"],
]);

/** @hime5 effect-three.curves.gosper.generations */
const GENERATIONS = 4;

/** @hime5 effect-three.curves.gosper.turns-per-half */
const TURNS_PER_HALF = 3;

/** @hime5 effect-three.curves.gosper.turn-signs */
const TURN_SIGNS: Readonly<Partial<Record<string, number>>> = { "+": 1, "-": -1 };

const grow = (word: string, generations: number): string => {
  if (generations === NOTHING) {
    return word;
  }
  const grown = EffArray.map((letter: string) => GROWTH.get(letter) ?? letter)(
    EffArray.fromIterable(word),
  );
  return grow(EffArray.join("")(grown), generations - STEP);
};

export const gosper = (size = WHOLE): readonly Vec3[] => {
  const path = [vec3()];
  let at = vec3();
  let angle = 0;
  for (const letter of grow("A", GENERATIONS)) {
    angle += ((TURN_SIGNS[letter] ?? NOTHING) * Math.PI) / TURNS_PER_HALF;
    if (letter === "F") {
      at = vec3(at.x + size * Math.cos(angle), at.y - size * Math.sin(angle));
      path.push(at);
    }
  }
  return path;
};
