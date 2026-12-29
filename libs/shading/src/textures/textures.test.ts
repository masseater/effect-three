import { vec2, vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, integer, record } from "fast-check";
import { DataTexture, RGBAFormat } from "three";

import {
  createCheckerTexture,
  cubeFaceIndex,
  cubeRenderTarget,
  data3DRenderTarget,
  depthTexture,
  mipLevelCount,
  mrtRenderTarget,
  msaaRenderTarget,
  sampleTexture2D,
  texelFetch,
  withSamplerOptions,
} from "./index.ts";

/** @hime5 effect-three.test.textures.zero */
const ZERO = 0;

/** @hime5 effect-three.test.textures.one */
const ONE = 1;

/** @hime5 effect-three.test.textures.four */
const FOUR = 4;

/** @hime5 effect-three.test.textures.six */
const SIX = 6;

/** @hime5 effect-three.test.textures.runs */
const RUNS = 100;

/** @hime5 effect-three.test.textures.uv-min */
const UV_MIN = -3;

/** @hime5 effect-three.test.textures.uv-max */
const UV_MAX = 3;

/** @hime5 effect-three.test.textures.size-max */
const SIZE_MAX = 16;

/** @hime5 effect-three.test.textures.authority */
const AUTHORITY =
  "Texture sampling respects wrap/filter bounds and descriptor invariants match three@0.188.0";

/** @hime5 effect-three.test.textures.plan */
interface TexturePlan {
  readonly uCoord: number;
  readonly vCoord: number;
  readonly sizePow: number;
}

/** @hime5 effect-three.test.textures.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.textures.plan-arb */
const texPlanArb = record({
  uCoord: double({ min: UV_MIN, max: UV_MAX, noNaN: true }),
  vCoord: double({ min: UV_MIN, max: UV_MAX, noNaN: true }),
  sizePow: integer({ min: ONE, max: FOUR }),
});

const runTextureCheck = (plan: TexturePlan): boolean => {
  const size = Math.min(SIZE_MAX, (ONE + ONE) ** plan.sizePow);
  const refTex = new DataTexture(new Uint8Array(size * size * FOUR), size, size, RGBAFormat);
  const checker = withSamplerOptions(createCheckerTexture(size), {
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    magFilter: "linear",
  });
  const sample = sampleTexture2D(checker, vec2(plan.uCoord, plan.vCoord));
  const corner = texelFetch(checker, ZERO, ZERO);
  const mipOk = mipLevelCount(size, size) === plan.sizePow + ONE;
  const targetsOk =
    msaaRenderTarget(size, size, FOUR).samples === FOUR &&
    mrtRenderTarget(size, size, FOUR).colorCount === FOUR &&
    cubeRenderTarget(size).depth === SIX &&
    data3DRenderTarget(size, size, size).is3D &&
    depthTexture({ width: size, height: size }).format === "depth24plus" &&
    cubeFaceIndex(vec3(ONE, ZERO, ZERO)) === ZERO;
  return (
    refTex.image.width === checker.width &&
    sample.red >= ZERO &&
    sample.red <= ONE &&
    corner.red === ZERO &&
    mipOk &&
    targetsOk
  );
};

const readTexObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.textures.sampling-and-render-targets-hold-invariants",
  owns: ["src/textures/sampling.ts#sampleTexture2D", "src/textures/descriptors.ts#renderTarget"],
  law: {
    statement:
      "Texture wrap/filter sampling stays inside [0, 1], mip counts equal log2(size)+1, and render target descriptors preserve geometry.",
    authority: AUTHORITY,
    limits: "Power-of-two textures up to 16x16 with UVs in [-3, 3].",
  },
  histories: {
    arbitrary: texPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", runTextureCheck(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readTexObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
