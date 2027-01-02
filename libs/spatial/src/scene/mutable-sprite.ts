import { HALF } from "@effect-three/core/numbers";

import { spriteGeometry } from "#/geometry/index.ts";
import type { FrustumTest, ObjectCopySource, SceneNodeBaseOptions } from "#/types.ts";

import { MutableMeshImpl } from "./mutable-mesh.ts";
import type { MutableMesh } from "./mutable-mesh.ts";
import { placedSphere, spriteSphere } from "./object-sphere.ts";

/** @hime5 effect-three.scene.mutable-drawables.sprite */
export interface MutableSprite extends MutableMesh {
  readonly center: { x: number; y: number };
  readonly clone: (recursive?: boolean) => MutableSprite;
}

class MutableSpriteImpl extends MutableMeshImpl implements MutableSprite {
  public readonly center = { x: HALF, y: HALF };

  public constructor(material: unknown, options: SceneNodeBaseOptions) {
    super({ kind: "sprite", geometry: spriteGeometry(), material, options });
  }

  public override intersectsFrustum(frustum: FrustumTest): boolean {
    return frustum.intersectsSphere(placedSphere(spriteSphere(this.center), this.matrixWorld));
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof MutableSpriteImpl) {
      this.center.x = source.center.x;
      this.center.y = source.center.y;
    }
    return this;
  }

  public override clone(recursive = true): MutableSprite {
    return new MutableSpriteImpl(this.material, {}).copy(this, recursive);
  }
}

export const createSprite = (
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableSprite => new MutableSpriteImpl(material, options);
