import type { GeometryHandleInit, GeometryRecord, MutableBufferGeometry } from "./contract.ts";
import { MutableBufferGeometryImpl } from "./mutable-geometry.ts";

/** @hime5 effect-three.buffer-geometry.instanced */
export interface MutableInstancedGeometry extends MutableBufferGeometry {
  readonly isInstancedBufferGeometry: true;
}

class InstancedGeometryImpl extends MutableBufferGeometryImpl implements MutableInstancedGeometry {
  public override readonly type = "InstancedBufferGeometry";
  public readonly isInstancedBufferGeometry = true;

  public override clone(): MutableInstancedGeometry {
    return new InstancedGeometryImpl({}).copy(this);
  }

  public override toJson(): GeometryRecord {
    const { instanceCount, isInstancedBufferGeometry } = this;
    return { ...super.toJson(), instanceCount, isInstancedBufferGeometry };
  }
}

export const createInstancedBufferGeometry = (
  init: GeometryHandleInit = {},
): MutableInstancedGeometry => new InstancedGeometryImpl(init);
