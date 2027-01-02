import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, pipe } from "effect";
import { boolean, constantFrom, integer, record } from "fast-check";
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  PointLight,
  RectAreaLight,
  SpotLight,
} from "three";
import type { Light } from "three";

import {
  createDirectionalLight,
  createHemisphereLight,
  createPointLight,
  createRectAreaLight,
  createSpotLight,
} from "./light-object.ts";

/** @hime5 effect-three.test.light-parity.plan */
const LIGHT_PLAN = { tolerance: 1e-4, runs: 200, grain: 8, reach: 40 } as const;

/** @hime5 effect-three.test.light-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.light-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.light-parity.case */
interface LightCase {
  readonly kind: string;
  readonly intensity: number;
  readonly reach: number;
  readonly angle: number;
  readonly color: string;
  readonly power: number;
  readonly isPowered: boolean;
}

/** @hime5 effect-three.test.light-parity.makers */
const MAKERS = {
  directional: createDirectionalLight,
  hemisphere: createHemisphereLight,
  point: createPointLight,
  spot: createSpotLight,
  area: createRectAreaLight,
} as const;

const isKnown = (kind: string): kind is keyof typeof MAKERS => kind in MAKERS;

type OwnLight = ReturnType<typeof createPointLight>;

const ownLight = (plan: LightCase): OwnLight => {
  const { kind, color, intensity, reach, angle } = plan;
  const shape = { distance: reach, angle, width: reach, height: angle, penumbra: angle };
  if (isKnown(kind)) {
    return MAKERS[kind]({ color, intensity, groundColor: color, ...shape });
  }
  return createPointLight();
};

const upstreamLight = ({ kind, color, intensity, reach, angle }: LightCase): Light => {
  if (kind === "directional") {
    return new DirectionalLight(color, intensity);
  }
  if (kind === "hemisphere") {
    return new HemisphereLight(color, color, intensity);
  }
  if (kind === "point") {
    return new PointLight(color, intensity, reach);
  }
  if (kind === "spot") {
    return new SpotLight(color, intensity, reach, angle, angle);
  }
  return new RectAreaLight(color, intensity, reach, angle);
};

const ownNumbers = (plan: LightCase): readonly number[] => {
  const light = ownLight(plan);
  if (plan.isPowered && plan.kind !== "directional" && plan.kind !== "hemisphere") {
    light.power = plan.power;
  }
  const { color, position, intensity } = light.clone();
  return [color.red, color.green, color.blue, position.x, position.y, position.zz, intensity];
};

const upstreamNumbers = (plan: LightCase): readonly number[] => {
  const light = upstreamLight(plan);
  if (plan.isPowered && "power" in light) {
    Object.assign(light, { power: plan.power });
  }
  const copied = light.clone();
  const { r: red, g: green, b: blue } = new Color().copy(copied.color);
  return [red, green, blue, ...copied.position, copied.intensity];
};

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every(
      (value, index) => Math.abs((own[index] ?? Number.NaN) - value) <= LIGHT_PLAN.tolerance,
    ),
  );

oracleProperty({
  id: "effect-three.lights.object-like-three",
  owns: [
    "src/lights/light-object.ts#createDirectionalLight",
    "src/lights/light-object.ts#createHemisphereLight",
    "src/lights/light-object.ts#createPointLight",
    "src/lights/light-object.ts#createRectAreaLight",
    "src/lights/light-object.ts#createSpotLight",
  ],
  law: {
    statement: "A light keeps the color, place and intensity of three through power and cloning.",
    authority: "three@0.188.0 lights",
    limits: "How lights shade is compared in pixel-match.",
  },
  histories: {
    arbitrary: record({
      kind: constantFrom("directional", "hemisphere", "point", "spot", "area"),
      intensity: integer({ min: 0, max: LIGHT_PLAN.reach }),
      reach: integer({ min: 1, max: LIGHT_PLAN.reach }),
      angle: integer({ min: 1, max: LIGHT_PLAN.grain }).map((step) => step / LIGHT_PLAN.grain),
      color: constantFrom("#ff8000", "#3366cc", "#ffffff"),
      power: integer({ min: 0, max: LIGHT_PLAN.reach }),
      isPowered: boolean(),
    }),
    runs: LIGHT_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    observe(plan.kind, isClose(ownNumbers(plan), upstreamNumbers(plan)));
  },
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three light numbers", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
