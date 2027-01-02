import { WHOLE } from "@effect-three/numbers";
import type { GpuRenderer } from "@effect-three/renderer/renderer";
import { createCubeDepthTexture, createCubeRenderTarget } from "@effect-three/shading/textures";
import { tslCubeTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";
import type { Effect } from "effect";
import { cubeTexture, vec3 } from "three/tsl";
import {
  CubeDepthTexture,
  CubeRenderTarget,
  FloatType,
  LessEqualCompare,
  UnsignedIntType,
} from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { nodeSurface } from "#/node-case.ts";

import { LENS, drawPort, drawUpstream } from "./depth-cube-draws.ts";
import { OFF_EDGE } from "./off-edge.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.depth-cube-formats */
const FORMATS = { depth24plus: UnsignedIntType, depth32float: FloatType } as const;

/** @hime5 effect-three.pixel-match.depth-cube-recipe */
interface DepthCubeRecipe {
  readonly name: string;
  readonly format: keyof typeof FORMATS;
  readonly isCaptured: boolean;
  readonly reference: Option.Option<number>;
}

/** @hime5 effect-three.pixel-match.depth-cube-spread */
const SPREAD = { base: 0.25, gain: 8 } as const;

/** @hime5 effect-three.pixel-match.depth-cube-references */
const REFERENCES = { drawn: 0.96, captured: 0.9 } as const;

/** @hime5 effect-three.pixel-match.depth-cube-held */
interface HeldTexture {
  value: unknown;
}

const readUpstream = (
  target: CubeRenderTarget,
  depth: CubeDepthTexture,
): ReturnType<typeof cubeTexture> => {
  const read = cubeTexture(target.texture, OFF_EDGE.upstream);
  const held: HeldTexture = read;
  held.value = depth;
  return read;
};

const upstreamSide = ({
  format,
  reference,
  isCaptured,
}: DepthCubeRecipe): Readonly<{
  shown: Parameters<typeof nodeSurface>[0]["upstream"];
  draw: (renderer: WebGPURenderer) => void;
}> => {
  const target = new CubeRenderTarget(LENS.size);
  const depth = new CubeDepthTexture(LENS.size, FORMATS[format]);
  Object.assign(target, { depthTexture: depth });
  const draw = drawUpstream(target, isCaptured);
  const read = readUpstream(target, depth);
  if (Option.isSome(reference)) {
    depth.compareFunction = LessEqualCompare;
    return { shown: vec3(read.compare(reference.value).mul(WHOLE)), draw };
  }
  return { shown: vec3(read.x.oneMinus().mul(SPREAD.gain).add(SPREAD.base)), draw };
};

const portSide = ({
  name,
  format,
  reference,
  isCaptured,
}: DepthCubeRecipe): Readonly<{
  shown: Parameters<typeof nodeSurface>[0]["port"];
  draw: Effect.Effect<void, never, GpuRenderer>;
}> => {
  const compared = Option.match(reference, {
    onNone: () => ({}),
    onSome: () => ({ compareFunction: "less-equal" }) as const,
  });
  const depthTexture = createCubeDepthTexture({ size: LENS.size, format, ...compared });
  const target = createCubeRenderTarget({ id: name, size: LENS.size, mipmaps: false });
  target.depthTexture = Option.some(depthTexture);
  const draw = drawPort(target, isCaptured);
  const read = tslCubeTexture(depthTexture, OFF_EDGE.port);
  if (Option.isSome(reference)) {
    return { shown: tslVec3(read.compare(reference.value)), draw };
  }
  return { shown: tslVec3(read.x.oneMinus().mul(SPREAD.gain).add(SPREAD.base)), draw };
};

const depthCubeCase = (recipe: DepthCubeRecipe): SurfaceCase => {
  const ahead = upstreamSide(recipe);
  const own = portSide(recipe);
  return {
    ...nodeSurface({ name: recipe.name, upstream: ahead.shown, port: own.shown }),
    before: { upstream: ahead.draw, port: own.draw },
  };
};

/** @hime5 effect-three.pixel-match.depth-cube-plain */
const PLAIN = { format: "depth24plus", isCaptured: false, reference: Option.none() } as const;

/** @hime5 effect-three.pixel-match.depth-cube-recipes */
const RECIPES: readonly DepthCubeRecipe[] = [
  { ...PLAIN, name: "cube depth of drawn faces" },
  { ...PLAIN, name: "cube depth in floats", format: "depth32float" },
  { ...PLAIN, name: "cube depth of a capture", isCaptured: true },
  {
    ...PLAIN,
    name: "compared cube depth of drawn faces",
    reference: Option.some(REFERENCES.drawn),
  },
  {
    ...PLAIN,
    name: "compared cube depth of a capture",
    isCaptured: true,
    reference: Option.some(REFERENCES.captured),
  },
];

/** @hime5 effect-three.pixel-match.depth-cube-cases */
export const DEPTH_CUBE_CASES: readonly SurfaceCase[] = EffArray.map(depthCubeCase)(RECIPES);
