import { WHOLE } from "@effect-three/numbers";
import type { createRenderTarget } from "@effect-three/renderer/renderer";
import { tslTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Option } from "effect";
import { texture, vec3 } from "three/tsl";
import { DepthTexture } from "three/webgpu";
import type { RenderTarget } from "three/webgpu";

import { FRAME_SIZE, PORT, UPSTREAM } from "#/node-case.ts";
import type { NodeCase } from "#/node-case.ts";

/** @hime5 effect-three.pixel-match.depth-spread */
const DEPTH_SPREAD = 12;

/** @hime5 effect-three.pixel-match.target-part */
export type TargetPart = "color" | "depth";

type PortTarget = ReturnType<typeof createRenderTarget>;

export const readPart = (
  { upstream, port }: Readonly<{ upstream: RenderTarget; port: PortTarget }>,
  part: TargetPart,
): Pick<NodeCase, "port" | "upstream"> => {
  if (part === "color") {
    return {
      upstream: texture(upstream.texture, UPSTREAM.uv).rgb,
      port: tslTexture(port.texture, PORT.uv).rgb,
    };
  }
  const depth = new DepthTexture(FRAME_SIZE, FRAME_SIZE);
  upstream.depthTexture = depth;
  return {
    upstream: vec3(WHOLE).sub(texture(depth, UPSTREAM.uv).x).mul(DEPTH_SPREAD),
    port: tslVec3(WHOLE)
      .sub(tslTexture(Option.getOrThrow(port.depthTexture), PORT.uv).x)
      .mul(DEPTH_SPREAD),
  };
};
