import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { tslSample, tslTexture, tslUnpackRGBToNormal } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Option, Predicate, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import { tslGtao } from "#/postprocessing/index.ts";
import type { MaterialInput, RendererHostLike } from "#/types.ts";

import { compileMaterialShaders } from "./index.ts";

/** @hime5 effect-three.test.gtao-expr.nums */
const NUM = { zero: 0, one: 1, four: 4, six: 6, eight: 8, twelve: 12 } as const;

/** @hime5 effect-three.test.gtao-expr.authority */
const AUTHORITY =
  "tslGtao evaluates tslSample normal callbacks at sampled UVs, wires configurable uSamples/uRadius/uThickness/uDistExp/uScale/uJitter uniforms, and emits naga-wasm-valid WGSL via renderFullscreenQuad.";

const validateWgsl = (wgsl: string): boolean => {
  try {
    validate(parseWgsl(wgsl));
    return true;
  } catch {
    return false;
  }
};

const makeSpyHost = (onQuad: (mat: MaterialInput) => void): RendererHostLike => ({
  backend: "headless",
  getDrawingBufferSize: Effect.succeed({ width: NUM.eight, height: NUM.eight }),
  getRenderTarget: Effect.succeedNone,
  setRenderTarget: () => Effect.void,
  setViewport: () => Effect.void,
  updateFrame: () => Effect.succeed(NUM.one),
  compileAsync: () => Effect.never,
  getBackendInfo: Effect.succeed({
    backend: "headless",
    adapter: { vendor: "spy", architecture: "cpu", description: "spy", isFallbackAdapter: true },
    isWebGpu: false,
    isEmulated: true,
    coordinateSystem: "webgpu",
    hasTimestampQueries: false,
  }),
  renderScene: () =>
    Effect.succeed({
      frame: NUM.one,
      drawCalls: NUM.zero,
      triangles: NUM.zero,
      instances: NUM.zero,
      backend: "headless",
    }),
  renderFullscreenQuad: (_target, mat) =>
    Effect.sync(() => {
      onQuad(mat);
    }),
});

const captureGtaoQuadMaterial = (): Option.Option<MaterialInput> => {
  const facingTex = tslTexture({ name: "uGtaoFacing" });
  const normalSampler = tslSample((uv) => tslUnpackRGBToNormal(facingTex.sample(uv).rgb));
  const cam = perspectiveCamera({ position: { x: NUM.zero, y: NUM.zero, zz: NUM.four } });
  const gtaoNode = tslGtao(tslTexture({ name: "uGtaoDepth" }), normalSampler, cam);
  gtaoNode.samples.value = NUM.twelve;
  let captured: Option.Option<MaterialInput> = Option.none();
  const host = makeSpyHost((mat) => {
    captured = Option.some(mat);
  });
  Effect.runSyncExit(gtaoNode.updateBefore({ renderer: host, frameId: NUM.one }));
  gtaoNode.dispose();
  return captured;
};

const verifyGtaoSampleWgsl = (): boolean => {
  const matOpt = captureGtaoQuadMaterial();
  if (Option.isNone(matOpt)) {
    return false;
  }
  const compiled = compileMaterialShaders({ material: matOpt.value, fullscreenQuad: true });
  return (
    EffString.includes("uGtaoFacing")(compiled.fragmentWgsl) &&
    EffString.includes("uSamples")(compiled.fragmentWgsl) &&
    compiled.userUniforms.length === NUM.six &&
    validateWgsl(compiled.vertexWgsl) &&
    validateWgsl(compiled.fragmentWgsl)
  );
};

const checkObs = (
  observations: readonly Observation[],
  key: string,
  expectedVal: boolean,
): Verdict => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      if (item.value === expectedVal) {
        return pass;
      }
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(key, key, item.value, expectedVal)),
        () => pass,
      );
    }
  }
  return Option.getOrElse(
    Option.fromUndefinedOr(differs(key, key, false, expectedVal)),
    () => pass,
  );
};

const isTrue = (val: boolean): boolean => Predicate.isBoolean(val) && val;

oracleProperty({
  id: "effect-three.postprocessing.gtao-sample-callback-and-wgsl",
  owns: ["src/postprocessing/display-nodes.ts#tslGtao"],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "WGSL naga-wasm validation of GTAO tslSample callback and configurable uniforms.",
  },
  histories: {
    enumerated: [{ caseId: "gtao-sample-wgsl" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("gtaoSampleWgsl", isTrue(verifyGtaoSampleWgsl()));
  },
  check: (_plan, observations, expected) => checkObs(observations, "gtaoSampleWgsl", expected.ok),
});
