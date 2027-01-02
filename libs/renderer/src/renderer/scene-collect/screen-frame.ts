import { WHOLE } from "@effect-three/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { tslScreenUV, tslTexture, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option, Predicate } from "effect";

import { toneKey } from "#/output-color/index.ts";
import { tslRenderOutput } from "#/postprocessing/index.ts";
import type { RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import type { SceneRenderInput } from "#/renderer/scene-input/index.ts";
import { createRenderTarget } from "#/renderer/targets/index.ts";
import type {
  MaterialInput,
  NodeMaterialHandle,
  RenderTargetHandle,
  ToneMappingKind,
} from "#/types.ts";

type ScreenSize = ReturnType<RendererRuntimeState["drawingBufferSize"]>;

interface ScreenFrameHost<TCounts> {
  readonly state: RendererRuntimeState;
  readonly screenSize?: () => ScreenSize;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<TCounts>;
  readonly renderFullscreenQuad?: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
}

/** @hime5 effect-three.renderer.screen-frame.frame */
interface ScreenFrame {
  readonly target: RenderTargetHandle;
  readonly outputs: Map<ToneMappingKind, NodeMaterialHandle>;
}

/** @hime5 effect-three.renderer.screen-frame.targets */
const SCREEN_TARGETS = new WeakSet<RenderTargetHandle>();

export const isScreen = (drawn: Option.Option<RenderTargetHandle>): boolean =>
  Option.match(drawn, {
    onNone: () => true,
    onSome: (target) => SCREEN_TARGETS.has(target),
  });

/** @hime5 effect-three.renderer.screen-frame.traits */
type FrameTraits = Pick<RendererRuntimeState, "hasStencil" | "samples"> &
  Pick<RenderTargetHandle, "format">;

const makeFrame = (size: ScreenSize, { hasStencil, samples, format }: FrameTraits): ScreenFrame => {
  const target = createRenderTarget({
    id: `screen-frame-${format}`,
    ...size,
    format,
    stencilBuffer: hasStencil,
    samples,
  });
  SCREEN_TARGETS.add(target);
  return { target, outputs: new Map() };
};

const makeQuad = (id: string, outputNode: ReturnType<typeof tslRenderOutput>): NodeMaterialHandle =>
  createNodeMaterial({
    id,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    blending: "none",
    outputNode,
  });

const makeOutput = (
  target: RenderTargetHandle,
  toneMapping: ToneMappingKind,
): NodeMaterialHandle => {
  const frame = tslTexture(target, tslScreenUV());
  const shown = tslRenderOutput(frame, { toneMapping });
  return makeQuad(`screen-output-${toneKey(toneMapping)}`, shown);
};

const makeCopy = (target: RenderTargetHandle): NodeMaterialHandle => {
  const frame = tslTexture(target, tslScreenUV());
  return makeQuad("screen-copy", tslVec4(frame));
};

const hasEnabledPass = EffArray.some<Readonly<{ enabled: boolean }>>(({ enabled }) => enabled);

const hasPostPasses = ({ postPipeline }: SceneRenderInput): boolean =>
  Predicate.isNotUndefined(postPipeline) && hasEnabledPass(postPipeline.passes);

const makeFrameStore = (traits: FrameTraits): ((size: ScreenSize) => ScreenFrame) => {
  let kept: Option.Option<ScreenFrame> = Option.none();
  return (size) => {
    if (Option.isSome(kept)) {
      kept.value.target.setSize(size.width, size.height);
      return kept.value;
    }
    const made = makeFrame(size, traits);
    kept = Option.some(made);
    return made;
  };
};

const drawInto = <TCounts>(
  host: ScreenFrameHost<TCounts>,
  target: RenderTargetHandle,
  input: SceneRenderInput,
): Effect.Effect<TCounts> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const kept = host.state.outputs.current();
      host.state.outputs.use(Option.none());
      host.state.setActiveRenderTarget(Option.some(target));
      return kept;
    }),
    () => host.renderScene(input),
    (kept) =>
      Effect.sync(() => {
        host.state.outputs.use(kept);
        host.state.setActiveRenderTarget(Option.none());
      }),
  );

export const makeScreenRenderer = <TCounts>(
  host: ScreenFrameHost<TCounts>,
): ((input: SceneRenderInput) => Effect.Effect<TCounts>) => {
  const { state, screenSize, renderFullscreenQuad } = host;
  if (Predicate.isUndefined(screenSize) || Predicate.isUndefined(renderFullscreenQuad)) {
    return host.renderScene;
  }
  const { hasStencil, samples } = state;
  const frameFor = makeFrameStore({ hasStencil, samples, format: "rgba16float" });
  const finishedFor = makeFrameStore({ hasStencil, samples, format: "rgba8unorm" });
  const paintFinished = (input: SceneRenderInput): Effect.Effect<TCounts> => {
    if (samples <= WHOLE && !hasStencil) {
      return host.renderScene(input);
    }
    const { target, outputs } = finishedFor(screenSize());
    const copy = outputs.getOrInsertComputed("none", () => makeCopy(target));
    return drawInto(host, target, input).pipe(
      Effect.tap(() => renderFullscreenQuad(Option.getOrNull(Option.none()), copy)),
    );
  };
  return (input) =>
    Effect.suspend(() => {
      if (Option.isSome(state.getActiveRenderTarget()) || hasPostPasses(input)) {
        return host.renderScene(input);
      }
      if (Predicate.isNotUndefined(input.directOutput)) {
        return paintFinished(input);
      }
      const { target, outputs } = frameFor(screenSize());
      const kind = state.getToneMapping();
      const output = outputs.getOrInsertComputed(kind, () => makeOutput(target, kind));
      return drawInto(host, target, input).pipe(
        Effect.tap(() => renderFullscreenQuad(Option.getOrNull(Option.none()), output)),
      );
    });
};
