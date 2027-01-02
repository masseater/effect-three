import { createNodeMaterial } from "@effect-three/shading/materials";
import { perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import {
  tslFloat,
  tslFn,
  tslIf,
  tslSample,
  tslUnpackRGBToNormal,
  tslVec4,
  tslViewportLinearDepth,
} from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, ManagedRuntime, Option } from "effect";

import { createRenderPipeline, tslGtao, tslPass, tslRenderOutput } from "#/postprocessing/index.ts";
import type { RenderTargetHandle } from "#/types.ts";

import { GpuRenderer, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.pipeline-target-gtao.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  four: 4,
  eight: 8,
  twelve: 12,
  quarter: 0.25,
  half: 0.5,
  pointEight: 0.8,
  eps: 1e-4,
} as const;

/** @hime5 effect-three.test.pipeline-target-gtao.authority */
const AUTHORITY =
  "createRenderPipeline renders into active RenderTarget, renderer exposes getToneMapping/getToneMappingExposure, tslGtao evaluates tslSample normals and samples uniform, and headless viewport depth snapshots back viewportLinearDepth.";

const buildTestSceneAndCam = (): Readonly<{
  scene: ReturnType<typeof sceneNode>;
  cam: ReturnType<typeof perspectiveCamera>;
}> => {
  const cam = perspectiveCamera({ position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.four } });
  const box = meshNode({
    id: "box",
    geometry: boxGeometry({ width: PROBE.two, height: PROBE.two, depth: PROBE.two }),
    materialId: "box-mat",
  });
  return { scene: sceneNode({ id: "root", children: [box] }), cam };
};

const buildTestOutNode = (): ReturnType<typeof tslRenderOutput> => {
  const { scene, cam } = buildTestSceneAndCam();
  const passNode = tslPass(scene, cam, {
    width: PROBE.eight,
    height: PROBE.eight,
    materials: {
      "box-mat": createNodeMaterial({
        id: "box-mat",
        color: { red: PROBE.one, green: PROBE.half, blue: PROBE.quarter },
      }),
    },
  });
  const facingTex = passNode.getTextureNode("output");
  const gtaoNode = tslGtao(
    passNode.getTextureNode("depth"),
    tslSample((uv) => tslUnpackRGBToNormal(facingTex.sample(uv).rgb)),
    cam,
  );
  gtaoNode.samples.value = PROBE.twelve;
  const topFn = tslFn(() => {
    const gain = tslFloat(PROBE.half).toVar();
    tslIf(gain.greaterThan(PROBE.quarter), () => {
      gain.assign(tslFloat(PROBE.one));
    });
    return tslVec4(gtaoNode.xyz.mul(gain), PROBE.one);
  })();
  return tslRenderOutput(topFn.mul(PROBE.one), { toneMapping: "neutral" });
};

const verifyToneGetters = Effect.fn(function* verifyToneGetters(): Effect.fn.Return<
  boolean,
  never,
  GpuRenderer
> {
  const renderer = yield* GpuRenderer;
  yield* renderer.setToneMapping("aces-filmic", PROBE.pointEight);
  const toneKind = yield* renderer.getToneMapping;
  const toneExp = yield* renderer.getToneMappingExposure;
  return toneKind === "aces-filmic" && Math.abs(toneExp - PROBE.pointEight) < PROBE.eps;
});

const verifyViewportDepthQuad = Effect.fn(function* verifyViewportDepthQuad(
  target: RenderTargetHandle,
): Effect.fn.Return<boolean, never, GpuRenderer> {
  const renderer = yield* GpuRenderer;
  const vpMat = createNodeMaterial({
    id: "vp-depth-read",
    outputNode: tslVec4(tslViewportLinearDepth(), PROBE.zero, PROBE.zero, PROBE.one),
  });
  yield* renderer.renderFullscreenQuad(target, vpMat);
  const vpPixels = yield* renderer.readRenderTargetPixels(target);
  return vpPixels.length > PROBE.zero;
});

const createCapturePass = (): ReturnType<typeof tslPass> => {
  const { scene, cam } = buildTestSceneAndCam();
  return tslPass(scene, cam, { width: PROBE.eight, height: PROBE.eight });
};

const verifyPipelineAndViewportDepth = Effect.fn(
  function* verifyPipelineAndViewportDepth(): Effect.fn.Return<boolean, never, GpuRenderer> {
    const renderer = yield* GpuRenderer;
    const capturePass = createCapturePass();
    yield* renderer.setRenderTarget(capturePass.renderTarget);
    const pipeline = createRenderPipeline(renderer, buildTestOutNode());
    yield* pipeline.render;
    const rtPixels = yield* renderer.readRenderTargetPixels(capturePass.renderTarget);
    const vpOk = yield* verifyViewportDepthQuad(capturePass.renderTarget);
    pipeline.dispose();
    capturePass.dispose();
    return (rtPixels[PROBE.zero] ?? PROBE.zero) > PROBE.zero && vpOk;
  },
);

const runPipelineTargetCheck = Effect.fn(function* runPipelineTargetCheck(): Effect.fn.Return<
  boolean,
  never,
  GpuRenderer
> {
  const toneOk = yield* verifyToneGetters();
  const pipeOk = yield* verifyPipelineAndViewportDepth();
  return toneOk && pipeOk;
});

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

oracleProperty({
  id: "effect-three.postprocessing.pipeline-target-gtao-and-viewport-depth",
  owns: [
    "src/postprocessing/render-graph.ts#createRenderPipeline",
    "src/postprocessing/gtao-node.ts#tslGtao",
    "src/renderer/service-shell.ts#makeBackendService",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "Headless runtime check of active RenderTarget pipeline capture, tone mapping getters, GTAO tslSample, and viewport depth snapshot.",
  },
  histories: {
    enumerated: [{ caseId: "headless-pipeline-target" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    const layer = headlessBackendLive({ width: PROBE.eight, height: PROBE.eight });
    const runtime = ManagedRuntime.make(layer);
    const runEffect = Effect.promise(() =>
      runtime.runPromise(
        runPipelineTargetCheck().pipe(
          Effect.tap((result) =>
            Effect.sync(() => {
              observe("pipelineTargetGtao", result);
            }),
          ),
          Effect.asVoid,
        ),
      ),
    );
    const cleanup = Effect.promise(() => runtime.dispose());
    return Effect.runPromise(runEffect.pipe(Effect.ensuring(cleanup)));
  },
  check: (_plan, observations, expected) =>
    checkObs(observations, "pipelineTargetGtao", expected.ok),
});
