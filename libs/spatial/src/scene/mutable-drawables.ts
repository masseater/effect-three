import { Option, Record as EffRecord } from "effect";

import { computeLineDistances } from "#/geometry/index.ts";
import type { BufferGeometryInput, SceneNodeBaseOptions } from "#/types.ts";

import { MutableMeshImpl } from "./mutable-mesh.ts";
import type { MutableMesh } from "./mutable-mesh.ts";

/** @hime5 effect-three.scene.mutable-drawables.line */
export interface MutableLine extends MutableMesh {
  readonly computeLineDistances: () => MutableLine;
  readonly clone: (recursive?: boolean) => MutableLine;
}

export class MutableLineImpl extends MutableMeshImpl implements MutableLine {
  public computeLineDistances(): this {
    let layout: Parameters<typeof computeLineDistances>[1] = "connected";
    if (this.kind === "line-segments") {
      layout = "pairs";
    }
    const measured = computeLineDistances(this.geometry.toDescriptor(), layout);
    const along = EffRecord.get(measured.attributes, "lineDistance");
    if (Option.isSome(along)) {
      this.geometry.setAttribute("lineDistance", along.value);
    }
    return this;
  }

  public override clone(recursive = true): MutableLine {
    return new MutableLineImpl({
      kind: this.kind,
      geometry: this.geometry,
      material: this.material,
      options: {},
    }).copy(this, recursive);
  }
}

export const createLine = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableLine => new MutableLineImpl({ kind: "line", geometry, material, options });

export const createLineLoop = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableLine => new MutableLineImpl({ kind: "line-loop", geometry, material, options });

export const createLineSegments = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableLine => new MutableLineImpl({ kind: "line-segments", geometry, material, options });

export const createPoints = (
  geometry: BufferGeometryInput = {},
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableMesh => new MutableMeshImpl({ kind: "points", geometry, material, options });
