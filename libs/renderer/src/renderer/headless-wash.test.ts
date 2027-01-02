import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Effect, Layer } from "effect";
import { boolean, integer, record } from "fast-check";

import { GpuRenderer, createRenderTarget, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless-wash.plan */
const PLAN = { runs: 100, shades: 255, visible: 1, hidden: 0 } as const;

/** @hime5 effect-three.test.headless-wash.first-seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.headless-wash.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.headless-wash.frame */
const FRAME = { width: 1, height: 1 } as const;

/** @hime5 effect-three.test.headless-wash.case */
interface WashCase {
  readonly alpha: boolean;
  readonly isHidden: boolean;
  readonly red: number;
}

const washAlpha = ({ isHidden }: WashCase): number => {
  if (isHidden) {
    return PLAN.hidden;
  }
  return PLAN.visible;
};

const washTwice = Effect.fn(function* washTwice(plan: WashCase) {
  const renderer = yield* GpuRenderer;
  const target = createRenderTarget(FRAME);
  yield* renderer.setRenderTarget(target);
  yield* renderer.clear();
  const untouched = yield* renderer.readRenderTargetPixels(target);
  const tint = { red: plan.red / PLAN.shades, green: 0, blue: 1 };
  yield* renderer.setClearColor(tint, washAlpha(plan));
  yield* renderer.clear();
  const tinted = yield* renderer.readRenderTargetPixels(target);
  return [...untouched, ...tinted];
});

const runHeadless = (plan: WashCase): Effect.Effect<readonly number[]> =>
  headlessBackendLive({ ...FRAME, alpha: plan.alpha }).pipe(
    Layer.build,
    Effect.flatMap((context) => washTwice(plan).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

const startingTexel = ({ alpha }: WashCase): string => {
  if (alpha) {
    return "0 0 0 0";
  }
  return "0 0 0 255";
};

const tintedTexel = ({ alpha, isHidden, red }: WashCase): string => {
  if (!isHidden) {
    return `${String(red)} 0 255 255`;
  }
  if (alpha) {
    return "0 0 0 0";
  }
  return `${String(red)} 0 255 0`;
};

oracleProperty({
  id: "effect-three.renderer.headless-wash",
  owns: ["src/renderer/frame-state/surface-opening.ts#createClearing"],
  law: {
    statement:
      "A transparent canvas starts clear and multiplies the clear color by its alpha; an opaque canvas starts black and keeps the color.",
    authority: "three@0.188.0 Renderer alpha option and WebGPUBackend.getClearColor",
    limits: "Fully hidden and fully visible clear colors on the headless backend.",
  },
  histories: {
    arbitrary: record({
      alpha: boolean(),
      isHidden: boolean(),
      red: integer({ min: 0, max: PLAN.shades }),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => `${startingTexel(plan)} ${tintedTexel(plan)}`,
  driver: (plan, observe) =>
    Effect.runPromise(
      runHeadless(plan).pipe(
        Effect.tap((texels) =>
          Effect.sync(() => {
            observe("washed texels", EffArray.join(" ")(EffArray.map(String)(texels)));
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "washed texels", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
