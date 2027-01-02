import { NOTHING } from "@effect-three/numbers";
import { tslOutput } from "@effect-three/tsl/tsl";
import { Effect, Option } from "effect";

import type { DirectOutput, RenderStats, RendererHostLike, ToneMappingKind } from "#/types.ts";

import { collectGraphUpdaters } from "./pass-target.ts";
import type { NodeFrameContext } from "./pass-target.ts";
import type { RenderPipelineHandle, RenderPipelineOptions } from "./render-graph.ts";
import { tslRenderOutput } from "./render-output.ts";
import { resolveVec4TslExpr } from "./texture-input.ts";

type SceneInput = Omit<Parameters<RendererHostLike["renderScene"]>[0], "directOutput">;

/** @hime5 effect-three.post.direct-pipeline.options */
export interface DirectPipelineOptions extends RenderPipelineOptions {
  readonly outputNode?: unknown;
  readonly dithering?: boolean;
}

/** @hime5 effect-three.post.direct-pipeline.handle */
export interface DirectPipelineHandle extends Omit<RenderPipelineHandle, "render"> {
  dithering: boolean;
  readonly render: (input: SceneInput) => Effect.Effect<RenderStats>;
}

/** @hime5 effect-three.post.direct-pipeline.look */
interface OutputLook {
  readonly node: unknown;
  readonly isConverted: boolean;
  readonly toneMapping: ToneMappingKind;
  readonly dithering: boolean;
}

const finish = (
  { node, isConverted, toneMapping, dithering }: OutputLook,
  premultipliedAlpha: boolean,
): ReturnType<typeof resolveVec4TslExpr> => {
  if (!isConverted) {
    return resolveVec4TslExpr(node);
  }
  return tslRenderOutput(node, { toneMapping, dithering, premultipliedAlpha });
};

const makeOutput = (look: OutputLook): DirectOutput => {
  const whole = finish(look, true);
  const straight = finish(look, false);
  return (isPremultiplied) => {
    if (isPremultiplied) {
      return whole;
    }
    return straight;
  };
};

const isSameLook = (left: OutputLook, right: OutputLook): boolean =>
  left.node === right.node &&
  left.isConverted === right.isConverted &&
  left.toneMapping === right.toneMapping &&
  left.dithering === right.dithering;

const makeOutputs = (): ((look: OutputLook) => DirectOutput) => {
  let kept: Option.Option<Readonly<{ look: OutputLook; output: DirectOutput }>> = Option.none();
  return (look) => {
    if (Option.isSome(kept) && isSameLook(kept.value.look, look)) {
      return kept.value.output;
    }
    const output = makeOutput(look);
    kept = Option.some({ look, output });
    return output;
  };
};

export const createDirectRenderPipeline = (
  renderer: RendererHostLike,
  options: DirectPipelineOptions = {},
): DirectPipelineHandle => {
  let disposed = false;
  const { dependencies = [], outputColorTransform = true, dithering = false } = options;
  const outputFor = makeOutputs();
  const prepare = Effect.fn(function* prepare(outputNode: unknown) {
    const frameId = yield* renderer.updateFrame(NOTHING);
    const frame: NodeFrameContext = { renderer, frameId };
    for (const dependency of dependencies) {
      yield* dependency.updateBefore(frame);
    }
    for (const update of collectGraphUpdaters(outputNode)) {
      yield* update(frame);
    }
  });
  const handle: DirectPipelineHandle = {
    outputNode: options.outputNode ?? tslOutput(),
    outputColorTransform,
    dithering,
    get disposed(): boolean {
      return disposed;
    },
    render: Effect.fn(function* renderDirectly(input) {
      yield* prepare(handle.outputNode);
      const chosen = yield* renderer.getRenderTarget;
      if (Option.isSome(chosen)) {
        return yield* renderer.renderScene(input);
      }
      const toneMapping = yield* renderer.getToneMapping;
      const directOutput = outputFor({
        node: handle.outputNode,
        isConverted: handle.outputColorTransform,
        toneMapping,
        dithering: handle.dithering,
      });
      return yield* renderer.renderScene({ ...input, directOutput });
    }),
    dispose: (): void => {
      disposed = true;
    },
  };
  return handle;
};
