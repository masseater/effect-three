import { HALF, ONE } from "@effect-three/core/numbers";
import { tslFloat, tslMix, tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { toneMappedNode } from "#/output-color/index.ts";

import type { FragCompileContext } from "./material-shader-slots.ts";
import {
  extractMrtNormalHookInput,
  isRawHook,
  resolveFogHookOption,
} from "./material-tsl-hooks.ts";
import {
  inlineColorHook,
  inlineHook,
  namedNode,
  outAlpha,
  shapeNode,
  surfaceInput,
} from "./surface-nodes.ts";
import type { SurfaceNode } from "./surface-nodes.ts";

const litColor = (): SurfaceNode => namedNode("vec3", "litColor");

const replaceOutput = (value: SurfaceNode, name: string): void => {
  if (value.type !== "vec4") {
    litColor().assign(shapeNode(value, "vec3"));
    return;
  }
  const whole = value.toVar(name);
  litColor().assign(whole.xyz);
  outAlpha().assign(whole.ww);
};

const mixBackdrop = ({ hooks }: FragCompileContext["material"]): void => {
  if (Option.isNone(hooks.backdropNode)) {
    return;
  }
  const alpha = Option.match(hooks.backdropAlphaNode, {
    onNone: () => tslFloat(ONE),
    onSome: (hook) => tslFloat(inlineHook(hook, "float")),
  });
  const backdrop = inlineHook(hooks.backdropNode.value, "vec3");
  litColor().assign(tslMix(litColor(), backdrop, alpha));
};

const applyFog = (ctx: FragCompileContext): void => {
  const fog = resolveFogHookOption(ctx.material, ctx.sceneFogNode, ctx.coord);
  if (Option.isSome(fog)) {
    tslVec4(litColor(), outAlpha()).toVar("tsl_output");
    litColor().assign(inlineHook(fog.value, "vec3"));
  }
};

export const overrideBlock = (ctx: FragCompileContext): void => {
  const { hooks } = ctx.material;
  mixBackdrop(ctx.material);
  if (Option.isSome(hooks.outputNode)) {
    replaceOutput(inlineColorHook(hooks.outputNode.value), "outOverride");
  }
  applyFog(ctx);
  if (Option.isSome(hooks.fragmentNode) && !isRawHook(hooks.fragmentNode.value)) {
    replaceOutput(inlineColorHook(hooks.fragmentNode.value), "tsl_frag_hook");
  }
};

const writeNormal = ({ material }: FragCompileContext): void => {
  const packed = namedNode("vec3", "vNormal").normalize().mul(HALF).add(HALF);
  const written = material.hooks.mrtNode.pipe(
    extractMrtNormalHookInput,
    Option.map((hook) => inlineHook(hook, "vec4")),
    Option.getOrElse(() => tslVec4(packed, ONE)),
  );
  written.toVar("outNormal");
};

export const finishBlock = (ctx: FragCompileContext): void => {
  const { material } = ctx;
  let color = litColor();
  if (material.toneMapped) {
    color = toneMappedNode(ctx.toneMapping, color, surfaceInput("exposure"));
  }
  if (material.premultipliedAlpha) {
    color = color.mul(outAlpha());
  }
  tslVec4(color, outAlpha()).toVar("outColor");
  if (ctx.hasMrtNormal) {
    writeNormal(ctx);
  }
};
