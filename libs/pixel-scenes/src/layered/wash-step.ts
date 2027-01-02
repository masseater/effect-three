import { MIDPOINT, WHOLE } from "@effect-three/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { tslUv, tslVec4 } from "@effect-three/tsl/tsl";
import { Effect, Option } from "effect";
import { uv, vec4 } from "three/tsl";
import { NodeMaterial, QuadMesh } from "three/webgpu";

import type { ClearedStep } from "./clear-steps.ts";

export const washed = (name: string): ClearedStep => ({
  upstream: (renderer): void => {
    const material = new NodeMaterial();
    material.fragmentNode = vec4(uv(), MIDPOINT, WHOLE);
    new QuadMesh(material).render(renderer);
  },
  port: (renderer): Effect.Effect<unknown> => {
    const material = createNodeMaterial({
      id: `${name} wash`,
      toneMapped: false,
      outputNode: tslVec4(tslUv(), MIDPOINT, WHOLE),
    });
    return renderer.getRenderTarget.pipe(
      Effect.flatMap((target) => renderer.renderFullscreenQuad(Option.getOrNull(target), material)),
    );
  },
});
