import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";

import { quadGeometry } from "#/geometry/index.ts";
import { meshClass } from "#/scene/index.ts";
import type { SceneNodeBaseOptions } from "#/types.ts";

import { createOrthographicCameraHandle } from "./mutable-ortho-camera.ts";
import type { MutableOrthographicCamera } from "./mutable-ortho-camera.ts";

type Mesh = InstanceType<ReturnType<typeof meshClass>>;

/** @hime5 effect-three.cameras.quad-mesh.handle */
export interface QuadMesh extends Mesh {
  readonly isQuadMesh: true;
  readonly camera: MutableOrthographicCamera;
}

class QuadMeshImpl extends meshClass() implements QuadMesh {
  public readonly isQuadMesh = true;
  public readonly camera: MutableOrthographicCamera;

  public constructor(material: unknown, options: SceneNodeBaseOptions) {
    super({ kind: "mesh", geometry: quadGeometry(), material, options });
    this.camera = createOrthographicCameraHandle({
      left: FLIPPED,
      right: WHOLE,
      top: WHOLE,
      bottom: FLIPPED,
      near: NOTHING,
      far: WHOLE,
    });
  }
}

export const createQuadMesh = (
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): QuadMesh => new QuadMeshImpl(material, options);
