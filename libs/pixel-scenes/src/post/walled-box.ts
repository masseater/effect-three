import { WHOLE } from "@effect-three/numbers";
import { fog } from "@effect-three/shading/lights";
import { basicMaterial, createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { BoxGeometry, Color, Fog, Mesh, MeshBasicMaterial } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.direct-ball */
export const BALL = { red: 0.9, green: 0.5, blue: 0.1 } as const;

/** @hime5 effect-three.pixel-match.direct-wall */
export const WALL = { red: 0.2, green: 0.45, blue: 0.7 } as const;

/** @hime5 effect-three.pixel-match.direct-box-size */
const SIZE = 1.1;

export const colorOf = ({ red, green, blue }: typeof BALL | typeof WALL): Color =>
  new Color(red, green, blue);

export const mistOver = (near: number, far: number): NonNullable<SurfaceCase["fog"]> => ({
  upstream: Object.assign(new Fog(WHOLE, near, far), { color: colorOf(WALL) }),
  port: fog({ color: WALL, near, far }),
});

/** @hime5 effect-three.pixel-match.direct-walled */
export const WALLED: Pick<SurfaceCase, "lights" | "port" | "scene" | "upstream"> = {
  upstream: () => new MeshBasicMaterial({ color: colorOf(BALL) }),
  port: (id) => basicMaterial({ id, color: BALL }),
  lights: [],
  scene: {
    upstream: (material) => [new Mesh(new BoxGeometry(SIZE, SIZE, SIZE), material)],
    port: () => {
      const scene = createSceneHandle({ background: WALL });
      const box = boxGeometry({ width: SIZE, height: SIZE, depth: SIZE });
      scene.add(createMesh(box, createMeshBasicNodeMaterial({ color: BALL })));
      return { scene, materials: {} };
    },
  },
};
