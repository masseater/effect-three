import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import {
  assignStmt,
  compileGlsl300,
  compileWgsl,
  shaderProgram,
  textureSampleNode,
  tslVec2,
  tslVec4,
  tslVertexIndex,
  varyingNode,
} from "@effect-three/tsl/tsl";

import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { fullscreenCorner, fullscreenUv } from "./vertex-blocks.ts";

type ShaderProgram = ReturnType<typeof shaderProgram>;

/** @hime5 effect-three.renderer.screen-copy-shaders.varyings */
const COPY_VARYINGS = [{ name: "vUv", type: "vec2", location: 0 }] as const;

/** @hime5 effect-three.renderer.screen-copy-shaders.source */
export const COPY_SOURCE = "uCopyTex";

const copyVertex = (uv: (corner: SurfaceNode) => SurfaceNode): ShaderProgram => {
  const corner = fullscreenCorner(tslVertexIndex());
  const coord = tslVec2(uv(corner));
  return shaderProgram("vertex", tslVec4(corner, NOTHING, WHOLE), {
    varyings: COPY_VARYINGS,
    statements: [assignStmt("vUv", coord)],
  });
};

const copyFragment = (): ShaderProgram =>
  shaderProgram("fragment", textureSampleNode(COPY_SOURCE, varyingNode("vec2", "vUv")), {
    bindings: [
      { name: COPY_SOURCE, kind: "texture", type: "vec4", bindingIndex: 0 },
      { name: `${COPY_SOURCE}_sampler`, kind: "sampler", type: "void", bindingIndex: 1 },
    ],
    varyings: COPY_VARYINGS,
  });

/** @hime5 effect-three.renderer.screen-copy-shaders.stages */
interface CopyShaders {
  readonly vertex: string;
  readonly fragment: string;
}

const turnedUv = (corner: SurfaceNode): SurfaceNode => corner.mul(MIDPOINT).add(MIDPOINT);

const copyUv = (isTurned: boolean): typeof turnedUv => {
  if (isTurned) {
    return turnedUv;
  }
  return fullscreenUv;
};

export const wgslCopyShaders = (isTurned = false): CopyShaders => ({
  vertex: compileWgsl(copyVertex(copyUv(isTurned))),
  fragment: compileWgsl(copyFragment()),
});

export const glslCopyShaders = (): CopyShaders => ({
  vertex: compileGlsl300(copyVertex(turnedUv)),
  fragment: compileGlsl300(copyFragment()),
});
