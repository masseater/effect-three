import {
  FIVE,
  FOUR,
  HALF,
  ONE,
  QUARTER,
  SIX,
  SIXTEEN,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { mat4Identity, mat4Invert } from "@effect-three/math/math";
import { tslTexture, tslUniform } from "@effect-three/tsl/tsl";

import { computeGpuProj, readCameraState } from "#/camera/index.ts";
import type { CameraInput, NodeMaterialHandle } from "#/types.ts";

import { buildGtao } from "./gtao-expr.ts";
import type { GtaoUniforms, NormalSource } from "./gtao-expr.ts";
import { gtaoNoiseTexture } from "./gtao-noise.ts";
import {
  createOffscreenTarget,
  drawOffscreen,
  makeOffscreenNode,
  resizeOffscreen,
  scaleSize,
} from "./offscreen-node.ts";
import type { OffscreenGraphNode, OffscreenTarget, PixelSize } from "./offscreen-node.ts";
import { createQuadMat, registerNodeExtraDeps } from "./pass-target.ts";
import type { TslFloatUniform, TslTexHandle } from "./texture-input.ts";

/** @hime5 effect-three.post.gtao-node.turn-sixths */
const TURN_SIXTHS = [ONE, FIVE, THREE, FOUR, TWO, ZERO] as const;

/** @hime5 effect-three.post.gtao-node.step-offsets */
const STEP_OFFSETS = [ZERO, HALF, QUARTER, HALF + QUARTER] as const;

/** @hime5 effect-three.post.gtao-node.node */
export interface GtaoGraphNode extends OffscreenGraphNode {
  readonly kind: "gtao";
  readonly depthNode: TslTexHandle;
  readonly normalNode: NormalSource | null;
  readonly camera: CameraInput;
  readonly radius: TslFloatUniform;
  readonly thickness: TslFloatUniform;
  readonly scale: TslFloatUniform;
  readonly samples: TslFloatUniform;
  resolutionScale: number;
  useTemporalFiltering: boolean;
}

type GtaoParts = Omit<GtaoGraphNode, keyof OffscreenGraphNode>;

const identity16 = (): readonly number[] => [...mat4Identity()];

const makeUniforms = (parts: Readonly<GtaoParts>): GtaoUniforms => ({
  radius: parts.radius,
  thickness: parts.thickness,
  scale: parts.scale,
  turn: tslUniform<number>(ZERO),
  stepOffset: tslUniform<number>(ONE),
  resolutionScale: tslUniform<number>(ONE),
  resolution: tslUniform<readonly [number, number]>([ONE, ONE]),
  projection: tslUniform(identity16()),
  projectionInverse: tslUniform(identity16()),
});

const syncFrameTurn = (
  uniforms: Pick<GtaoUniforms, "turn" | "stepOffset">,
  node: Readonly<GtaoParts>,
  frameId: number,
): void => {
  uniforms.turn.value = ZERO;
  uniforms.stepOffset.value = ONE;
  if (node.useTemporalFiltering) {
    uniforms.turn.value = (TURN_SIXTHS[frameId % TURN_SIXTHS.length] ?? ZERO) / SIX;
    uniforms.stepOffset.value = STEP_OFFSETS[frameId % STEP_OFFSETS.length] ?? ZERO;
  }
};

const syncUniforms = (
  uniforms: GtaoUniforms,
  node: Readonly<GtaoParts>,
  frame: Readonly<{ size: PixelSize; frameId: number }>,
): void => {
  const { size } = frame;
  const projection = computeGpuProj(readCameraState(node.camera));
  uniforms.projection.value = projection;
  uniforms.projectionInverse.value = mat4Invert(projection);
  uniforms.resolutionScale.value = node.resolutionScale;
  uniforms.resolution.value = [size.width, size.height];
  syncFrameTurn(uniforms, node, frame.frameId);
};

const makeMaterialCache = (
  output: OffscreenTarget,
  parts: Readonly<GtaoParts>,
  uniforms: GtaoUniforms,
): Readonly<{ current: () => NodeMaterialHandle; release: () => void }> => {
  const { id, texNode } = output;
  const noise = tslTexture(gtaoNoiseTexture(`${id}-noise`));
  const isPerspective = readCameraState(parts.camera).kind === "perspective";
  const build = (samples: number): NodeMaterialHandle => {
    const { depthNode: depth, normalNode: normal } = parts;
    const color = buildGtao({ depth, normal, noise, uniforms, isPerspective, samples });
    registerNodeExtraDeps(texNode, color);
    return createQuadMat(`${id}-quad-${String(samples)}`, color);
  };
  let samples = parts.samples.value;
  let material = build(samples);
  return {
    current: (): NodeMaterialHandle => {
      if (parts.samples.value !== samples) {
        material.dispose();
        samples = parts.samples.value;
        material = build(samples);
      }
      return material;
    },
    release: (): void => {
      material.dispose();
    },
  };
};

export const tslGtao = (
  depthNode: TslTexHandle,
  normalNode: NormalSource | null,
  camera: CameraInput,
): GtaoGraphNode => {
  const output = createOffscreenTarget("gtao", "rgba8unorm");
  const parts: GtaoParts = {
    kind: "gtao",
    depthNode,
    normalNode,
    camera,
    radius: tslUniform<number>(QUARTER),
    thickness: tslUniform<number>(ONE),
    scale: tslUniform<number>(ONE),
    samples: tslUniform<number>(SIXTEEN),
    resolutionScale: ONE,
    useTemporalFiltering: false,
  };
  const uniforms = makeUniforms(parts);
  const materials = makeMaterialCache(output, parts, uniforms);
  const node: GtaoGraphNode = makeOffscreenNode(output, parts, {
    render: ({ renderer, frameId = ZERO }, drawingSize) => {
      const size = scaleSize(drawingSize, node.resolutionScale, Math.round);
      resizeOffscreen(output, size);
      syncUniforms(uniforms, node, { size, frameId });
      return drawOffscreen(renderer, output, materials.current());
    },
    release: materials.release,
  });
  return node;
};
