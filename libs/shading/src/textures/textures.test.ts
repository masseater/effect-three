import { vec2, vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, integer, record } from "fast-check";
import { DataTexture, RGBAFormat } from "three";

import {
  cubeRenderTarget,
  data3DRenderTarget,
  depthTexture,
  mrtRenderTarget,
  msaaRenderTarget,
  withSamplerOptions,
} from "./descriptors.ts";
import {
  createCheckerTexture,
  cubeFaceIndex,
  mipLevelCount,
  sampleTexture2D,
  texelFetch,
} from "./sampling.ts";

/** @hime5 effect-three.test.textures.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.textures.sample-table */
const SAMPLE = { n4: 4, n6: 6 } as const;

/** @hime5 effect-three.test.textures.step */
const STEP = 1;

/** @hime5 effect-three.test.textures.whole */
const WHOLE = 1;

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
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.textures.plan-arb */
const texPlanArb = record({
  uCoord: double({ min: UV_MIN, max: UV_MAX, noNaN: true }),
  vCoord: double({ min: UV_MIN, max: UV_MAX, noNaN: true }),
  sizePow: integer({ min: 1, max: 4 }),
});

const runTextureCheck = (plan: TexturePlan): boolean => {
  const size = Math.min(SIZE_MAX, (WHOLE + WHOLE) ** plan.sizePow);
  const refTex = new DataTexture(new Uint8Array(size * size * SAMPLE.n4), size, size, RGBAFormat);
  const checker = withSamplerOptions(createCheckerTexture(size), {
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    magFilter: "linear",
  });
  const sample = sampleTexture2D(checker, vec2(plan.uCoord, plan.vCoord));
  const corner = texelFetch(checker, NOTHING, NOTHING);
  const mipOk = mipLevelCount(size, size) === plan.sizePow + STEP;
  const targetsOk =
    msaaRenderTarget(size, size, SAMPLE.n4).samples === SAMPLE.n4 &&
    mrtRenderTarget(size, size, SAMPLE.n4).colorCount === SAMPLE.n4 &&
    cubeRenderTarget(size).depth === SAMPLE.n6 &&
    data3DRenderTarget(size, size, size).is3D &&
    depthTexture({ width: size, height: size }).format === "depth24plus" &&
    cubeFaceIndex(vec3(WHOLE, NOTHING, NOTHING)) === NOTHING;
  return (
    refTex.image.width === checker.width &&
    sample.red >= NOTHING &&
    sample.red <= WHOLE &&
    corner.red === NOTHING &&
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
