import { standardMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { tslMrt, tslNormalView, tslVec4 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Option, Predicate, String as EffString } from "effect";
import { parseWgsl, validate } from "naga-wasm";

import {
  compileBloomDisplayGlsl,
  compileBloomDisplayWgsl,
  compileFxaaDisplayGlsl,
  compileFxaaDisplayWgsl,
  compileGtaoGlsl,
  compileGtaoWgsl,
  compileRenderOutputGlsl,
  compileRenderOutputWgsl,
  createCustomNode,
  createRenderPipeline,
  tslBloom,
  tslFxaa,
  tslGtao,
  tslPass,
  tslRenderOutput,
} from "./index.ts";

type HostLike = Parameters<typeof createRenderPipeline>[0];
type QuadMatArg = Parameters<HostLike["renderFullscreenQuad"]>[1];
type ActiveRtArg = NonNullable<Parameters<HostLike["setRenderTarget"]>[0]>;

/** @hime5 effect-three.test.render-graph.nums */
const NUM = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  eight: 8,
  size: 16,
  fov: 50,
  near: 0.1,
  far: 20,
  half: 0.5,
  bloomStrength: 0.6,
  bloomRadius: 0.34,
  bloomThresh: 0.25,
  gtaoRadius: 3.2,
  gtaoSamples: 8,
} as const;

/** @hime5 effect-three.test.render-graph.authority */
const AUTHORITY =
  "Postprocessing render graph executes real offscreen RenderTargets, topological composed-AST updateBefore ordering, valid WGSL/GLSL compilation without placeholder strings, and clean disposal.";

/** @hime5 effect-three.test.render-graph.tone-modes */
const TONE_MODES: readonly Parameters<typeof compileRenderOutputWgsl>[0][] = [
  "none",
  "linear",
  "reinhard",
  "cineon",
  "aces-filmic",
  "agx",
  "neutral",
];

/** @hime5 effect-three.test.render-graph.color-spaces */
const COLOR_SPACES: readonly ("srgb" | "linear-srgb")[] = ["srgb", "linear-srgb"];

/** @hime5 effect-three.test.render-graph.scenarios */
const SCENARIOS = ["shaders", "custom-node", "pipeline-mock"] as const;

type GraphScenario = (typeof SCENARIOS)[number];

/** @hime5 effect-three.test.render-graph.mock-info */
const MOCK_BACKEND_INFO = {
  backend: "webgpu" as const,
  isWebGpu: true,
  isEmulated: false,
  coordinateSystem: "webgpu" as const,
  hasTimestampQueries: false,
  adapter: { vendor: "", architecture: "", description: "mock", isFallbackAdapter: false },
};

const rtLabel = (rt: Option.Option<ActiveRtArg>): string =>
  Option.match(rt, { onNone: () => "screen", onSome: (target) => target.id });

const nextMockStats = (frame: number): ReturnType<HostLike["renderScene"]> =>
  Effect.succeed({
    frame,
    drawCalls: NUM.one,
    triangles: NUM.two,
    instances: NUM.one,
    backend: "webgpu" as const,
  });

const createMockHostRenderer = (): Readonly<{
  host: HostLike;
  order: readonly string[];
  compiledSources: readonly string[];
  quadMats: readonly QuadMatArg[];
}> => {
  let frame: number = NUM.zero;
  let activeRt: Option.Option<ActiveRtArg> = Option.none();
  const order: string[] = [];
  const compiledSources: string[] = [];
  const quadMats: QuadMatArg[] = [];
  const incFrame = (): number => {
    frame += NUM.one;
    return frame;
  };
  const recordCompile = (src: string): number => {
    compiledSources.push(src);
    return src.length;
  };
  const host: HostLike = {
    backend: "webgpu",
    getDrawingBufferSize: Effect.succeed({ width: NUM.size, height: NUM.size }),
    getRenderTarget: Effect.sync(() => activeRt),
    setRenderTarget: (rt) =>
      Effect.sync(() => {
        activeRt = Option.fromNullishOr(rt);
      }),
    setViewport: () => Effect.void,
    renderScene: () =>
      Effect.sync(() => {
        order.push(rtLabel(activeRt));
      }).pipe(Effect.andThen(() => nextMockStats(frame))),
    renderFullscreenQuad: (target, mat) =>
      Effect.sync(() => {
        order.push(rtLabel(Option.fromNullishOr(target)));
        quadMats.push(mat);
      }),
    compileAsync: (src) => Effect.forkChild(Effect.sync(() => recordCompile(src))),
    updateFrame: () => Effect.sync(incFrame),
    getBackendInfo: Effect.succeed(MOCK_BACKEND_INFO),
  };
  return { host, order, compiledSources, quadMats };
};

const isValidWgsl = (wgsl: string): boolean => {
  validate(parseWgsl(wgsl));
  return true;
};

const hasGlsl300 = EffString.includes("#version 300 es");

const verifyRenderOutputVariants = (): boolean => {
  for (const mode of TONE_MODES) {
    for (const space of COLOR_SPACES) {
      if (
        !isValidWgsl(compileRenderOutputWgsl(mode, space)) ||
        !hasGlsl300(compileRenderOutputGlsl(mode, space))
      ) {
        return false;
      }
    }
  }
  return true;
};

const verifyAllDisplayShaders = (): boolean => {
  const gtao = {
    radius: NUM.gtaoRadius,
    thickness: NUM.two,
    distanceExponent: NUM.one,
    scale: NUM.one,
    samples: NUM.gtaoSamples,
    temporalBlend: NUM.zero,
  };
  const bloom = {
    strength: NUM.bloomStrength,
    radius: NUM.bloomRadius,
    threshold: NUM.bloomThresh,
  };
  return (
    verifyRenderOutputVariants() &&
    isValidWgsl(compileGtaoWgsl(gtao)) &&
    hasGlsl300(compileGtaoGlsl(gtao)) &&
    isValidWgsl(compileBloomDisplayWgsl(bloom)) &&
    hasGlsl300(compileBloomDisplayGlsl(bloom)) &&
    isValidWgsl(compileFxaaDisplayWgsl()) &&
    hasGlsl300(compileFxaaDisplayGlsl())
  );
};

const verifyCustomNodeLifecycle = (): Effect.Effect<boolean> =>
  Effect.gen(function* checkCustom() {
    const { host } = createMockHostRenderer();
    let count: number = NUM.zero;
    let disposedHook = false;
    const custom = createCustomNode({
      id: "frame-once",
      updateBeforeType: "frame",
      updateBefore: () => {
        count += NUM.one;
      },
      dispose: () => {
        disposedHook = true;
      },
    });
    yield* custom.updateBefore({ renderer: host, frameId: NUM.one });
    yield* custom.updateBefore({ renderer: host, frameId: NUM.one });
    yield* custom.updateBefore({ renderer: host, frameId: NUM.two });
    custom.dispose();
    yield* custom.updateBefore({ renderer: host, frameId: NUM.three });
    return count === NUM.two && custom.disposed && disposedHook;
  });

const buildTestPassNode = (): ReturnType<typeof tslPass> => {
  const cam = cameraLookAt(
    perspectiveCamera({
      fovDegrees: NUM.fov,
      aspect: NUM.one,
      near: NUM.near,
      far: NUM.far,
      position: { x: NUM.zero, y: NUM.zero, zz: NUM.four },
    }),
    { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
  );
  const scene = sceneNode({
    id: "rg-scene",
    children: [meshNode({ id: "m1", geometry: boxGeometry({}), materialId: "mat1" })],
  });
  const passNode = tslPass(scene, cam, {
    samples: NUM.zero,
    resolutionScale: NUM.half,
    format: "rgba16float",
    materials: { mat1: standardMaterial({ id: "mat1" }) },
  });
  passNode.setMRT(
    tslMrt({ output: tslVec4(NUM.one, NUM.one, NUM.one, NUM.one), normal: tslNormalView() }),
  );
  passNode.setViewport({ x: NUM.zero, y: NUM.zero, width: NUM.eight, height: NUM.eight });
  return passNode;
};

/** @hime5 effect-three.test.render-graph.chain-bundle */
interface ChainBundle {
  readonly passNode: ReturnType<typeof tslPass>;
  readonly pipeline: ReturnType<typeof createRenderPipeline>;
  readonly targetIds: Readonly<{
    pass: string;
    gtao: string;
    bloom: string;
    out: string;
    fxaa: string;
  }>;
  readonly getBloomWidth: () => number;
  readonly disposeAll: () => boolean;
}

const disposeTargets = (
  items: readonly Readonly<{
    readonly dispose: () => void;
    readonly renderTarget: Readonly<{ disposed: boolean }>;
  }>[],
  pipeline: Readonly<{ readonly dispose: () => void; readonly disposed: boolean }>,
): boolean => {
  let allDone = true;
  for (const item of items) {
    item.dispose();
    allDone &&= item.renderTarget.disposed;
  }
  pipeline.dispose();
  return allDone && pipeline.disposed;
};

const assembleComposedChain = (host: HostLike): ChainBundle => {
  const passNode = buildTestPassNode();
  const gtao = tslGtao(
    passNode.getTextureNode("depth"),
    passNode.getTextureNode("normal"),
    passNode.camera,
  );
  gtao.useTemporalFiltering = true;
  const bloom = tslBloom(passNode.getTextureNode("output"), {
    strength: NUM.bloomStrength,
    radius: NUM.bloomRadius,
    threshold: NUM.bloomThresh,
  });
  const outNode = tslRenderOutput(
    gtao.getTextureNode().red.mul(bloom.add(passNode)),
    "neutral",
    "srgb",
  );
  const fxaa = tslFxaa(outNode);
  const pipeline = createRenderPipeline(host, fxaa, { outputColorTransform: false });
  return {
    passNode,
    pipeline,
    targetIds: {
      pass: passNode.renderTarget.id,
      gtao: gtao.renderTarget.id,
      bloom: bloom.renderTarget.id,
      out: outNode.renderTarget.id,
      fxaa: fxaa.renderTarget.id,
    },
    getBloomWidth: () => bloom.renderTarget.width,
    disposeAll: () => disposeTargets([passNode, gtao, bloom, outNode, fxaa], pipeline),
  };
};

const checkCompiledWgslValid = (sources: readonly string[]): boolean => {
  if (sources.length === NUM.zero) {
    return false;
  }
  for (const src of sources) {
    if (EffString.includes("// pass:")(src) || !isValidWgsl(src)) {
      return false;
    }
  }
  return true;
};

const checkQuadMaterialsDialectAgnostic = (mats: readonly QuadMatArg[]): boolean => {
  if (mats.length < NUM.four) {
    return false;
  }
  for (const mat of mats) {
    const hasOutNode = "outputNode" in mat && Predicate.isObject(mat.outputNode);
    const hasRawFrag = "fragmentNode" in mat && Predicate.isString(mat.fragmentNode);
    if (!hasOutNode || hasRawFrag) {
      return false;
    }
  }
  return true;
};

const isOrderValid = (order: readonly string[], ids: ChainBundle["targetIds"]): boolean => {
  const passIdx = order.indexOf(ids.pass);
  const gtaoIdx = order.indexOf(ids.gtao);
  const bloomIdx = order.indexOf(ids.bloom);
  const outIdx = order.indexOf(ids.out);
  const fxaaIdx = order.indexOf(ids.fxaa);
  const screenIdx = order.lastIndexOf("screen");
  return (
    passIdx >= NUM.zero &&
    passIdx < gtaoIdx &&
    passIdx < bloomIdx &&
    gtaoIdx < outIdx &&
    bloomIdx < outIdx &&
    outIdx < fxaaIdx &&
    fxaaIdx < screenIdx
  );
};

const checkMockChainState = (passNode: ReturnType<typeof tslPass>, bloomWidth: number): boolean =>
  passNode.renderTarget.width === NUM.eight &&
  bloomWidth === NUM.size &&
  Option.isSome(passNode.getTexture("normal")) &&
  Option.isSome(passNode.getTexture("depth")) &&
  Predicate.isString(passNode.getViewZNode().ast.op);

const verifyComposedPipelineMock = (): Effect.Effect<boolean> =>
  Effect.gen(function* body() {
    const trace = createMockHostRenderer();
    const chain = assembleComposedChain(trace.host);
    const compiledCount = yield* chain.passNode.compileAsync(trace.host);
    const stats = yield* chain.pipeline.render;
    const renderOk =
      compiledCount === NUM.one &&
      stats.drawCalls >= NUM.two &&
      checkCompiledWgslValid(trace.compiledSources) &&
      checkQuadMaterialsDialectAgnostic(trace.quadMats);
    const orderOk =
      isOrderValid(trace.order, chain.targetIds) &&
      checkMockChainState(chain.passNode, chain.getBloomWidth());
    return renderOk && orderOk && chain.disposeAll();
  });

/** @hime5 effect-three.test.render-graph.runners */
const SCENARIO_RUNNERS: Readonly<Record<GraphScenario, () => Effect.Effect<boolean>>> = {
  shaders: () => Effect.succeed(verifyAllDisplayShaders()),
  "custom-node": verifyCustomNodeLifecycle,
  "pipeline-mock": verifyComposedPipelineMock,
};

const checkGraphObs = (observations: readonly Observation[], expected: boolean): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === "graphOk") {
      actual = item.value;
    }
  }
  if (!Predicate.isBoolean(actual) || actual !== expected) {
    return Option.getOrElse(
      Option.fromUndefinedOr(differs("graphOk", "graphOk", actual, expected)),
      () => pass,
    );
  }
  return pass;
};

oracleProperty({
  id: "effect-three.postprocessing.wave2-render-graph",
  owns: [
    "src/postprocessing/render-graph.ts#tslPass",
    "src/postprocessing/render-graph.ts#createRenderPipeline",
    "src/postprocessing/display-nodes.ts#tslGtao",
    "src/postprocessing/display-nodes.ts#tslBloom",
    "src/postprocessing/display-nodes.ts#tslFxaa",
    "src/postprocessing/display-nodes.ts#tslRenderOutput",
    "src/postprocessing/display-nodes.ts#createCustomNode",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "All 7 tone mappings, sRGB/linear output, composed TSL AST traversal, real offscreen RenderTargets, and clean disposal.",
  },
  histories: SCENARIOS,
  model: () => ({ graphOk: true }),
  driver: (scenario, observe) =>
    Effect.runPromise(
      SCENARIO_RUNNERS[scenario]().pipe(
        Effect.tap((ok) =>
          Effect.sync(() => {
            observe("graphOk", ok);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_scenario, observations, expected) => checkGraphObs(observations, expected.graphOk),
});
