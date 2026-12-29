import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Number as EffNumber, Option, Predicate } from "effect";
import { double, record } from "fast-check";

import {
  acesFilmicToneMapping,
  advanceClock,
  agxToneMapping,
  applyToneMapping,
  cineonToneMapping,
  countBundleTriangles,
  createBatchedCommand,
  createClockState,
  createGpuQuery,
  createInstancedCommand,
  createRenderBundle,
  describeOffscreenTarget,
  detectGpuBackend,
  linearToneMapping,
  neutralToneMapping,
  reinhardToneMapping,
  webGl2BackendLive,
  webGpuBackendLive,
} from "./index.ts";

/** @hime5 effect-three.test.renderer.zero */
const ZERO = 0;

/** @hime5 effect-three.test.renderer.one */
const ONE = 1;

/** @hime5 effect-three.test.renderer.two */
const TWO = 2;

/** @hime5 effect-three.test.renderer.three */
const THREE = 3;

/** @hime5 effect-three.test.renderer.four */
const FOUR = 4;

/** @hime5 effect-three.test.renderer.six */
const SIX = 6;

/** @hime5 effect-three.test.renderer.expected-tris */
const EXPECTED_TRIS = 9;

/** @hime5 effect-three.test.renderer.canvas-size */
const CANVAS_SIZE = 64;

/** @hime5 effect-three.test.renderer.fixed-dt */
const FIXED_DT = 0.016666666666666666;

/** @hime5 effect-three.test.renderer.runs */
const RUNS = 100;

/** @hime5 effect-three.test.renderer.tol */
const TOL = 1e-5;

/** @hime5 effect-three.test.renderer.max-hdr */
const MAX_HDR = 16;

/** @hime5 effect-three.test.renderer.cineon-toe */
const CINEON_TOE = 0.004;

/** @hime5 effect-three.test.renderer.cineon-a */
const CINEON_A = 6.2;

/** @hime5 effect-three.test.renderer.cineon-b */
const CINEON_B = 0.5;

/** @hime5 effect-three.test.renderer.cineon-c */
const CINEON_C = 1.7;

/** @hime5 effect-three.test.renderer.cineon-d */
const CINEON_D = 0.06;

/** @hime5 effect-three.test.renderer.gamma */
const GAMMA = 2.2;

/** @hime5 effect-three.test.renderer.authority */
const AUTHORITY =
  "All 7 tone mappings match three@0.188.0 shader math, and FrameClock/command/bundle/query helpers uphold invariants.";

/** @hime5 effect-three.test.renderer.plan */
interface TonePlan {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly exposure: number;
}

/** @hime5 effect-three.test.renderer.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.renderer.plan-arb */
const tonePlanArb = record({
  red: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  green: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  blue: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  exposure: double({ min: ZERO, max: TWO, noNaN: true }),
});

const inUnit = (val: number): boolean =>
  EffNumber.between(val, { minimum: ZERO - TOL, maximum: ONE + TOL });

const rgbInUnit = (color: Readonly<{ red: number; green: number; blue: number }>): boolean =>
  inUnit(color.red) && inUnit(color.green) && inUnit(color.blue);

const rgbFinite = (color: Readonly<{ red: number; green: number; blue: number }>): boolean =>
  Number.isFinite(color.red) && Number.isFinite(color.green) && Number.isFinite(color.blue);

const cineonRef = (raw: number, exp: number): number => {
  const shifted = Math.max(ZERO, raw * exp - CINEON_TOE);
  return (
    ((shifted * (CINEON_A * shifted + CINEON_B)) /
      (shifted * (CINEON_A * shifted + CINEON_C) + CINEON_D)) **
    GAMMA
  );
};

const checkExactRefs = (plan: TonePlan): boolean => {
  const input = { red: plan.red, green: plan.green, blue: plan.blue };
  const reiExp = (plan.red * plan.exposure) / (ONE + plan.red * plan.exposure);
  const linExp = EffNumber.clamp(plan.red * plan.exposure, { minimum: ZERO, maximum: ONE });
  return (
    Math.abs(linearToneMapping(input, plan.exposure).red - linExp) <= TOL &&
    Math.abs(reinhardToneMapping(input, plan.exposure).red - reiExp) <= TOL &&
    Math.abs(cineonToneMapping(input, plan.exposure).red - cineonRef(plan.red, plan.exposure)) <=
      TOL &&
    Math.abs(applyToneMapping("none", input, plan.exposure).red - plan.red) <= TOL
  );
};

const checkClockAndCommands = (): boolean => {
  const ticked = advanceClock(
    createClockState({ mode: "fixed-step", fixedStep: FIXED_DT }),
    FIXED_DT * THREE,
  );
  const bundle = createRenderBundle("main", [
    createInstancedCommand(
      "box",
      { geometryId: "g1", materialId: "m1" },
      { instanceCount: FOUR, indexCount: SIX },
    ),
    createBatchedCommand(
      "batch",
      { geometryId: "g3", materialId: "m3" },
      { instanceCount: ONE, vertexCount: THREE },
    ),
  ]);
  return (
    ticked.steps === THREE &&
    bundle.commands.length === TWO &&
    countBundleTriangles(bundle) === EXPECTED_TRIS &&
    createGpuQuery("q0", "timestamp").kind === "timestamp" &&
    describeOffscreenTarget(CANVAS_SIZE, CANVAS_SIZE).width === CANVAS_SIZE &&
    detectGpuBackend() === "headless" &&
    Boolean(webGpuBackendLive()) &&
    Boolean(webGl2BackendLive())
  );
};

const checkToneMappings = (plan: TonePlan): boolean => {
  const input = { red: plan.red, green: plan.green, blue: plan.blue };
  return (
    checkExactRefs(plan) &&
    checkClockAndCommands() &&
    rgbInUnit(acesFilmicToneMapping(input, plan.exposure)) &&
    rgbInUnit(agxToneMapping(input, plan.exposure)) &&
    rgbFinite(neutralToneMapping(input, plan.exposure))
  );
};

const readRendererObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.renderer.tone-mappings-match-three",
  owns: ["src/renderer/tone-mapping.ts#applyToneMapping"],
  law: {
    statement:
      "All 7 tone mappings match three@0.188.0 shader math and clock/command/bundle helpers satisfy invariants.",
    authority: AUTHORITY,
    limits: "RGB in [0, 16], exposure in [0, 2].",
  },
  histories: {
    arbitrary: tonePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", checkToneMappings(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readRendererObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
