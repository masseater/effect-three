import { HALF } from "@effect-three/core/numbers";
import { Option, Record as EffRecord } from "effect";

import { computeLineDistances, spriteGeometry } from "#/geometry/index.ts";
import type { BufferGeometryInput, SceneNodeBaseOptions } from "#/types.ts";

import { MutableMeshImpl } from "./mutable-mesh.ts";
import type { MutableMesh } from "./mutable-mesh.ts";

/** @hime5 effect-three.scene.mutable-drawables.line */
export interface MutableLine extends MutableMesh {
  readonly computeLineDistances: () => MutableLine;
}

/** @hime5 effect-three.scene.mutable-drawables.sprite */
export interface MutableSprite extends MutableMesh {
  readonly center: { x: number; y: number };
}

class MutableLineImpl extends MutableMeshImpl implements MutableLine {
  public computeLineDistances(): MutableLine {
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

export const createSprite = (
  material: unknown = "",
  options: SceneNodeBaseOptions = {},
): MutableSprite =>
  Object.assign(
    new MutableMeshImpl({ kind: "sprite", geometry: spriteGeometry(), material, options }),
    { center: { x: HALF, y: HALF } },
  );
