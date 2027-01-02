import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { createQuadMesh } from "@effect-three/spatial/cameras";
import { tslUv, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { uv, vec4 } from "three/tsl";
import { QuadMesh, NodeMaterial } from "three/webgpu";

import type { ClearedStep } from "./clear-steps.ts";
import { flatCase } from "./flat-case.ts";

/** @hime5 effect-three.pixel-match.quad-blue */
const BLUE = 0.25;

/** @hime5 effect-three.pixel-match.quad-cases */
export const QUAD_CASES = EffArray.map(flatCase)([
  {
    name: "quad mesh over the whole target",
    steps: [
      {
        upstream: (renderer: Parameters<ClearedStep["upstream"]>[0]): void => {
          const material = new NodeMaterial();
          material.fragmentNode = vec4(uv().x, uv().y, BLUE, BLUE + BLUE + BLUE + BLUE);
          new QuadMesh(material).render(renderer);
        },
        port: (
          renderer: Parameters<ClearedStep["port"]>[0],
        ): ReturnType<typeof renderer.renderScene> => {
          const at = tslUv();
          const quad = createQuadMesh(
            createMeshBasicNodeMaterial({
              fragmentNode: tslVec4(at.x, at.y, BLUE, BLUE + BLUE + BLUE + BLUE),
            }),
          );
          return renderer.renderScene({ scene: quad, camera: quad.camera, materials: {} });
        },
      },
    ],
  },
]);
