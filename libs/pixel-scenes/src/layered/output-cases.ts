import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { createRenderTarget } from "@effect-three/renderer/renderer";
import {
  tslBlendMode,
  tslMix,
  tslMrt,
  tslNormalView,
  tslOutput,
  tslStep,
  tslTexture,
  tslUv,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";
import { mix, mrt, normalView, output, step, texture, uv, vec3, vec4 } from "three/tsl";
import {
  AdditiveBlending,
  BlendMode,
  Color,
  CustomBlending,
  NormalBlending,
  OneFactor,
  OneMinusSrcColorFactor,
  RenderTarget,
} from "three/webgpu";

import { FRAME_SIZE, PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

import { OPACITY, UNSET, WASH, drawPort, drawUpstream } from "./output-draws.ts";
import type { OutputRecipe, SkinOutputs } from "./output-draws.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 pixel-scenes.layered.output-cases.given-recipe */
type GivenRecipe = Partial<OutputRecipe> & Pick<OutputRecipe, "name" | "names">;

/** @hime5 effect-three.pixel-match.output-made */
interface MadeOutputs extends SkinOutputs {
  readonly upstream: () => ReturnType<typeof mrt>;
  readonly port: () => ReturnType<typeof tslMrt>;
}

/** @hime5 effect-three.pixel-match.output-pair */
interface DrawnPair {
  readonly upstream: RenderTarget;
  readonly port: ReturnType<typeof createRenderTarget>;
}

/** @hime5 effect-three.pixel-match.output-shown-alpha */
const SHOWN_ALPHA = 0.3;

const sideBySide = (
  { names }: OutputRecipe,
  { upstream, port }: DrawnPair,
): Pick<Parameters<typeof nodeSurface>[0], "port" | "upstream"> => {
  let left = vec4(NOTHING).mul(WHOLE);
  let right = tslVec4(NOTHING, NOTHING, NOTHING, NOTHING);
  for (const [index, picture] of upstream.textures.entries()) {
    const edge = index / names.length;
    const kept = Option.getOrThrow(port.getAttachment(names[index] ?? ""));
    left = mix(left, texture(picture, UPSTREAM.uv), step(edge, UPSTREAM.uv.x));
    right = tslVec4(tslMix(right, tslTexture(kept, PORT.uv), tslStep(edge, PORT.uv.x)));
  }
  return {
    upstream: mix(left.rgb, vec3(left.a), SHOWN_ALPHA),
    port: tslMix(right.xyz, tslVec3(right.ww), SHOWN_ALPHA),
  };
};

const makePair = ({ name, names, samples = NOTHING }: OutputRecipe): DrawnPair => {
  const size = { width: FRAME_SIZE, height: FRAME_SIZE };
  const upstream = new RenderTarget(FRAME_SIZE, FRAME_SIZE, { count: names.length, samples });
  for (const [index, picture] of upstream.textures.entries()) {
    picture.name = names[index] ?? "";
  }
  const attachments = EffArray.map((title: string) => ({
    name: title,
    format: "rgba8unorm" as const,
  }))(names);
  return { upstream, port: createRenderTarget({ ...size, id: name, samples, attachments }) };
};

const outputCase = (given: GivenRecipe): SurfaceCase => {
  const recipe: OutputRecipe = { drawn: UNSET, skin: UNSET, ...given };
  const pair = makePair(recipe);
  return {
    ...nodeSurface({ name: recipe.name, ...sideBySide(recipe, pair) }),
    before: {
      upstream: drawUpstream(pair.upstream, recipe),
      port: drawPort(pair.port, recipe),
    },
  };
};

const glowing = (strength: number): MadeOutputs => ({
  upstream: () => mrt({ output, glow: vec4(uv(), MIDPOINT, strength) }),
  port: () => tslMrt({ output: tslOutput(), glow: tslVec4(tslUv(), MIDPOINT, strength) }),
});

/** @hime5 effect-three.pixel-match.output-glow-pair */
const GLOWING = glowing(OPACITY);

/** @hime5 effect-three.pixel-match.output-blend-recipe */
interface BlendRecipe {
  readonly name: string;
  readonly strength: number;
  readonly upstream: () => BlendMode;
  readonly port: ReturnType<typeof tslBlendMode>;
}

const blendedRecipe = ({ name, strength, upstream, port }: BlendRecipe): GivenRecipe => {
  const glow = glowing(strength);
  return {
    name,
    names: ["output", "glow"],
    drawn: {
      upstream: () => glow.upstream().setBlendMode("glow", upstream()),
      port: () => glow.port().setBlendMode("glow", port),
    },
  };
};

/** @hime5 effect-three.pixel-match.output-blends */
const BLENDS: readonly BlendRecipe[] = [
  {
    name: "an output blended over",
    strength: 0.5,
    upstream: () => new BlendMode(NormalBlending),
    port: tslBlendMode(),
  },
  {
    name: "an output added up",
    strength: 0.55,
    upstream: () => new BlendMode(AdditiveBlending),
    port: tslBlendMode({ blending: "additive" }),
  },
  {
    name: "an output blended by its own factors",
    strength: 0.65,
    upstream: () =>
      Object.assign(new BlendMode(CustomBlending), {
        blendSrc: OneFactor,
        blendDst: OneMinusSrcColorFactor,
      }),
    port: tslBlendMode({ blending: "custom", blendSrc: "one", blendDst: "one-minus-src-color" }),
  },
];

/** @hime5 effect-three.pixel-match.output-cases */
export const OUTPUT_CASES: readonly SurfaceCase[] = EffArray.map(outputCase)([
  { name: "a shaded and a glowing output", names: ["output", "glow"], drawn: GLOWING },
  { name: "a smoothed glowing output", names: ["output", "glow"], drawn: GLOWING, samples: 4 },
  { name: "an output nothing writes", names: ["output", "spare"] },
  { name: "three outputs out of order", names: ["output", "spare", "glow"], drawn: GLOWING },
  {
    name: "an output without alpha",
    names: ["output", "facing"],
    drawn: {
      upstream: () => mrt({ output: output.mul(MIDPOINT), facing: normalView }),
      port: () => tslMrt({ output: tslOutput().mul(MIDPOINT), facing: tslNormalView() }),
    },
  },
  ...EffArray.map(blendedRecipe)(BLENDS),
  {
    name: "an output cleared to its own color",
    names: ["output", "glow"],
    drawn: {
      upstream: () =>
        GLOWING.upstream().setClearColor(
          "glow",
          new Color(WASH.blue, WASH.red, WASH.green),
          WASH.alpha,
        ),
      port: () =>
        GLOWING.port().setClearColor(
          "glow",
          { red: WASH.blue, green: WASH.red, blue: WASH.green },
          WASH.alpha,
        ),
    },
  },
  {
    name: "an output given by the material",
    names: ["output", "glow"],
    drawn: {
      upstream: () => mrt({ output, glow: vec4(normalView, WHOLE) }),
      port: () => tslMrt({ output: tslOutput(), glow: tslVec4(tslNormalView(), WHOLE) }),
    },
    skin: {
      upstream: () => mrt({ glow: vec4(uv(), MIDPOINT, OPACITY) }),
      port: () => tslMrt({ glow: tslVec4(tslUv(), MIDPOINT, OPACITY) }),
    },
  },
]);
