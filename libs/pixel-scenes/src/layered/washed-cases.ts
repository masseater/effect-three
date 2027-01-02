import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { Array as EffArray } from "effect";
import { Color, MeshBasicNodeMaterial } from "three/webgpu";

import type { flatCase } from "./flat-case.ts";

type SurfaceCase = ReturnType<typeof flatCase>;

/** @hime5 effect-three.pixel-match.washed-recipe */
interface WashedRecipe {
  readonly name: string;
  readonly opacity: number;
  readonly wash: NonNullable<SurfaceCase["wash"]>;
}

/** @hime5 effect-three.pixel-match.washed-ball */
const BALL = { red: 0.9, green: 0.5, blue: 0.1 } as const;

/** @hime5 effect-three.pixel-match.washed-tint */
const TINT = { red: 0.2, green: 0.45, blue: 0.3 } as const;

/** @hime5 effect-three.pixel-match.washed-recipes */
const RECIPES: readonly WashedRecipe[] = [
  { name: "a ball on a faded screen", opacity: 1, wash: { color: TINT, alpha: 0.4 } },
  { name: "a faint ball on a faded screen", opacity: 0.5, wash: { color: TINT, alpha: 0.4 } },
  { name: "a faint ball on a clear screen", opacity: 0.5, wash: { color: TINT, alpha: 0 } },
  { name: "a faint ball on an opaque screen", opacity: 0.5, wash: { color: TINT } },
];

const washedCase = ({ name, opacity, wash }: WashedRecipe): SurfaceCase => ({
  name,
  upstream: () =>
    new MeshBasicNodeMaterial({
      color: new Color(BALL.red, BALL.green, BALL.blue),
      transparent: true,
      opacity,
    }),
  port: (id) =>
    createMeshBasicNodeMaterial({ id, color: BALL, transparent: true, opacity }).toDescriptor(),
  lights: [],
  wash,
});

/** @hime5 effect-three.pixel-match.washed-cases */
export const WASHED_CASES: readonly SurfaceCase[] = EffArray.map(washedCase)(RECIPES);
