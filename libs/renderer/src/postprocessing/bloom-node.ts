import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { tslUniform, tslVec2 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect } from "effect";

import type { NodeMaterialHandle, RendererHostLike } from "#/types.ts";

import { BLOOM_LEVELS, buildBlur, buildComposite, buildHighPass } from "./bloom-expr.ts";
import type { BloomHighPassInput, BloomTint } from "./bloom-expr.ts";
import {
  createOffscreenTarget,
  drawOffscreen,
  makeOffscreenNode,
  resizeOffscreen,
  scaleSize,
} from "./offscreen-node.ts";
import type { OffscreenGraphNode, OffscreenTarget, PixelSize } from "./offscreen-node.ts";
import { createQuadMat } from "./pass-target.ts";
import { resolveVec4TslExpr } from "./texture-input.ts";
import type { TslFloatUniform, TslTexHandle, TslVec4Expr } from "./texture-input.ts";

/** @hime5 effect-three.post.bloom-node.defaults */
const BLOOM_DEFAULTS = { smoothWidth: 0.01 } as const;

/** @hime5 effect-three.post.bloom-node.options */
export interface BloomNodeOptions {
  readonly strength?: number;
  readonly radius?: number;
  readonly threshold?: number;
  readonly resolutionScale?: number;
  readonly highPass?: (input: BloomHighPassInput) => TslVec4Expr;
}

/** @hime5 effect-three.post.bloom-node.node */
export interface BloomGraphNode extends OffscreenGraphNode {
  readonly kind: "bloom";
  readonly source: unknown;
  readonly strength: TslFloatUniform;
  readonly radius: TslFloatUniform;
  readonly threshold: TslFloatUniform;
  readonly smoothWidth: TslFloatUniform;
  readonly tintColors: readonly BloomTint[];
  resolutionScale: number;
}

/** @hime5 effect-three.post.bloom-node.level */
interface BloomLevel {
  readonly across: OffscreenTarget;
  readonly down: OffscreenTarget;
  readonly resize: (size: PixelSize) => void;
  readonly draw: (renderer: RendererHostLike) => Effect.Effect<void>;
  readonly release: () => void;
}

type TexelSize = ReturnType<typeof tslUniform<readonly [number, number]>>;

const makeLevel = (source: OffscreenTarget, kernelRadius: number): BloomLevel => {
  const across = createOffscreenTarget("bloom-across", "rgba16float");
  const down = createOffscreenTarget("bloom-down", "rgba16float");
  const texel: TexelSize = tslUniform<readonly [number, number]>([ONE, ONE]);
  const acrossStep = tslVec2(texel.x, ZERO);
  const downStep = tslVec2(ZERO, texel.y);
  const acrossMat = createQuadMat(
    `${across.id}-quad`,
    buildBlur(source.texNode, acrossStep, kernelRadius),
  );
  const downMat = createQuadMat(
    `${down.id}-quad`,
    buildBlur(across.texNode, downStep, kernelRadius),
  );
  return {
    across,
    down,
    resize: (size): void => {
      resizeOffscreen(across, size);
      resizeOffscreen(down, size);
      texel.value = [ONE / size.width, ONE / size.height];
    },
    draw: (renderer) =>
      Effect.andThen(
        drawOffscreen(renderer, across, acrossMat),
        drawOffscreen(renderer, down, downMat),
      ),
    release: (): void => {
      across.renderTarget.dispose();
      down.renderTarget.dispose();
      acrossMat.dispose();
      downMat.dispose();
    },
  };
};

const makeLevels = (bright: OffscreenTarget): readonly BloomLevel[] => {
  const levels: BloomLevel[] = [];
  let source = bright;
  for (const { kernelRadius } of BLOOM_LEVELS) {
    const level = makeLevel(source, kernelRadius);
    levels.push(level);
    source = level.down;
  }
  return levels;
};

const makeTints = (): readonly BloomTint[] =>
  EffArray.makeBy(BLOOM_LEVELS.length, () =>
    tslUniform<readonly [number, number, number]>([ONE, ONE, ONE]),
  );

type BloomParts = Omit<BloomGraphNode, keyof OffscreenGraphNode>;

const makeParts = (source: unknown, options: BloomNodeOptions): BloomParts => ({
  kind: "bloom",
  source,
  strength: tslUniform(options.strength ?? ONE),
  radius: tslUniform(options.radius ?? ZERO),
  threshold: tslUniform(options.threshold ?? ZERO),
  smoothWidth: tslUniform<number>(BLOOM_DEFAULTS.smoothWidth),
  tintColors: makeTints(),
  resolutionScale: options.resolutionScale ?? HALF,
});

/** @hime5 effect-three.post.bloom-node.stages */
interface BloomStages {
  readonly bright: OffscreenTarget;
  readonly levels: readonly BloomLevel[];
  readonly output: OffscreenTarget;
  readonly highPassMat: NodeMaterialHandle;
  readonly compositeMat: NodeMaterialHandle;
}

const makeStages = (parts: Readonly<BloomParts>, options: BloomNodeOptions): BloomStages => {
  const bright = createOffscreenTarget("bloom-bright", "rgba16float");
  const output = createOffscreenTarget("bloom", "rgba16float");
  const levels = makeLevels(bright);
  const highPass = options.highPass ?? buildHighPass;
  const { threshold, smoothWidth } = parts;
  const input = resolveVec4TslExpr(parts.source);
  const blurs = EffArray.map((level: BloomLevel): TslTexHandle => level.down.texNode)(levels);
  return {
    bright,
    levels,
    output,
    highPassMat: createQuadMat(`${bright.id}-quad`, highPass({ input, threshold, smoothWidth })),
    compositeMat: createQuadMat(
      `${output.id}-quad`,
      buildComposite(blurs, parts.tintColors, parts),
    ),
  };
};

const resizeStages = (stages: BloomStages, full: PixelSize): void => {
  let size = full;
  resizeOffscreen(stages.bright, size);
  resizeOffscreen(stages.output, size);
  for (const level of stages.levels) {
    level.resize(size);
    size = scaleSize(size, HALF, Math.floor);
  }
};

const drawStages = (stages: BloomStages, renderer: RendererHostLike): Effect.Effect<void> =>
  Effect.gen(function* draw() {
    yield* drawOffscreen(renderer, stages.bright, stages.highPassMat);
    for (const level of stages.levels) {
      yield* level.draw(renderer);
    }
    yield* drawOffscreen(renderer, stages.output, stages.compositeMat);
  });

export const tslBloom = (source: unknown, options: BloomNodeOptions = {}): BloomGraphNode => {
  const parts = makeParts(source, options);
  const stages = makeStages(parts, options);
  const node: BloomGraphNode = makeOffscreenNode(stages.output, parts, {
    render: ({ renderer }, size) => {
      resizeStages(stages, scaleSize(size, node.resolutionScale, Math.floor));
      return drawStages(stages, renderer);
    },
    release: () => {
      stages.bright.renderTarget.dispose();
      stages.highPassMat.dispose();
      stages.compositeMat.dispose();
      for (const level of stages.levels) {
        level.release();
      }
    },
  });
  return node;
};
