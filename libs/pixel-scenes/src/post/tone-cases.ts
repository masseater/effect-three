import { WHOLE } from "@effect-three/numbers";
import { tslRenderOutput } from "@effect-three/renderer/postprocessing";
import { customToneMapping } from "@effect-three/renderer/renderer";
import { tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { Effect } from "effect";
import { renderOutput, vec4 } from "three/tsl";
import { ConvertNode, CustomToneMapping, SRGBColorSpace } from "three/webgpu";
import type { Node } from "three/webgpu";

import { PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.tone-cases.curve */
const CURVE = { knee: 0.35, tint: 0.6 } as const;

const upstreamCurve = (color: Node, exposure: Node): Node => {
  const lit = new ConvertNode<"vec3">(color, "vec3").mul(
    new ConvertNode<"float">(exposure, "float"),
  );
  return lit.div(lit.add(CURVE.knee)).mul(CURVE.tint);
};

/** @hime5 effect-three.pixel-match.tone-cases.port-curve */
const PORT_CURVE = customToneMapping("knee", (color, exposure) => {
  const lit = tslVec3(color).mul(exposure);
  return tslVec3(lit.div(lit.add(CURVE.knee)).mul(CURVE.tint));
});

const makeUpstream = (): Node<"vec3"> => {
  const lit = vec4(UPSTREAM.unit, WHOLE);
  const output = renderOutput(lit, CustomToneMapping, SRGBColorSpace);
  const color = new ConvertNode<"vec3">(lit, "vec3");
  return Object.assign(color, { node: output });
};

/** @hime5 effect-three.pixel-match.tone-cases.surface */
const CUSTOM_TONE: SurfaceCase = nodeSurface({
  name: "a tone curve of the user",
  upstream: makeUpstream(),
  port: tslRenderOutput(tslVec4(PORT.unit, WHOLE), { toneMapping: PORT_CURVE }).xyz,
});

/** @hime5 effect-three.pixel-match.tone-cases.user-curves */
export const TONE_CASES: readonly SurfaceCase[] = [
  {
    ...CUSTOM_TONE,
    before: {
      upstream: (renderer): void => {
        renderer.library.addToneMapping(upstreamCurve, CustomToneMapping);
      },
      port: Effect.void,
    },
  },
];
