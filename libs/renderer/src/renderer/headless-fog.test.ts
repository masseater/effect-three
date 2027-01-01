import { fog, fogExp2 } from "@effect-three/shading/lights";
import { basicMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { planeGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Effect, Number as EffNumber, Option } from "effect";
import { boolean, double, record } from "fast-check";

import { GpuRenderer, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless-fog.frame */
const FRAME = { size: 9, middle: 4, fov: 50, near: 0.1, far: 50, card: 90, runs: 30 } as const;

/** @hime5 effect-three.test.headless-fog.color */
const COLOR = {
  card: { red: 1, green: 0.2, blue: 0 },
  mist: { red: 0.1, green: 0.6, blue: 1 },
} as const;

/** @hime5 effect-three.test.headless-fog.formula */
const FORMULA = { one: 1, two: 2, three: 3, byte: 255, tolerance: 1 } as const;

/** @hime5 effect-three.test.headless-fog.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FORMULA.one];

/** @hime5 effect-three.test.headless-fog.backend */
const BACKEND = headlessBackendLive({
  width: FRAME.size,
  height: FRAME.size,
  toneMapping: "none",
});

/** @hime5 effect-three.test.headless-fog.plan */
interface Plan {
  readonly isLinear: boolean;
  readonly distance: number;
  readonly near: number;
  readonly span: number;
  readonly density: number;
}

/** @hime5 effect-three.test.headless-fog.plans */
const PLANS = record({
  isLinear: boolean(),
  distance: double({ min: 1, max: 20, noNaN: true }),
  near: double({ min: 0, max: 5, noNaN: true }),
  span: double({ min: 1, max: 20, noNaN: true }),
  density: double({ min: 0, max: 0.3, noNaN: true }),
});

const fogAmount = ({ isLinear, distance, near, span, density }: Plan): number => {
  if (!isLinear) {
    return FORMULA.one - Math.exp(-((density * distance) ** FORMULA.two));
  }
  const along = EffNumber.clamp((distance - near) / span, { minimum: 0, maximum: 1 });
  return along ** FORMULA.two * (FORMULA.three - FORMULA.two * along);
};

const drawCard = (plan: Plan): Effect.Effect<number, never, GpuRenderer> =>
  Effect.gen(function* draw() {
    const renderer = yield* GpuRenderer;
    let mist = fogExp2({ color: COLOR.mist, density: plan.density });
    if (plan.isLinear) {
      mist = fog({ color: COLOR.mist, near: plan.near, far: plan.near + plan.span });
    }
    const card = meshNode({
      id: "card",
      materialId: "card",
      geometry: planeGeometry({ width: FRAME.card, height: FRAME.card }),
    });
    const view = perspectiveCamera({
      fovDegrees: FRAME.fov,
      aspect: 1,
      near: FRAME.near,
      far: FRAME.far,
      position: { x: 0, y: 0, zz: plan.distance },
    });
    yield* renderer.renderScene({
      scene: sceneNode({ id: "root", children: [card] }),
      camera: cameraLookAt(view, { x: 0, y: 0, zz: 0 }),
      materials: { card: basicMaterial({ id: "card", color: COLOR.card, toneMapped: false }) },
      fog: mist,
    });
    const [red = Number.NaN] = yield* renderer.readPixels({
      x: FRAME.middle,
      y: FRAME.middle,
      width: 1,
      height: 1,
    });
    return red;
  });

oracleProperty({
  id: "effect-three.renderer.headless-fog",
  owns: [
    "src/renderer/headless-shading.ts#shadeFragment",
    "src/renderer/scene-fog.ts#readSceneFog",
  ],
  law: {
    statement: "A card facing the camera blends towards the fog colour by its distance.",
    authority: "three@0.188.0 rangeFogFactor and densityFogFactor",
    limits: "Distances of 1 to 20 units on an unlit card.",
  },
  histories: { arbitrary: PLANS, runs: FRAME.runs, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    const { card, mist } = COLOR;
    return (card.red + (mist.red - card.red) * fogAmount(plan)) * FORMULA.byte;
  },
  driver: (plan, observe) =>
    Effect.runPromise(
      drawCard(plan).pipe(
        Effect.tap((red) =>
          Effect.sync(() => {
            observe("red", red);
          }),
        ),
        Effect.asVoid,
        Effect.provide(BACKEND),
      ),
    ),
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) => {
        const gap = Math.abs(Number(value) - expected);
        return Option.fromUndefinedOr(differs("red", "fogged red", gap <= FORMULA.tolerance, true));
      }),
      Option.getOrElse(() => pass),
    ),
});
