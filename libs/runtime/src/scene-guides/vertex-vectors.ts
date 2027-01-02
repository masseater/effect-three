import {
  createVec3,
  mat3NormalMatrix,
  vec3,
  vec3Add,
  vec3ApplyMat3,
  vec3Normalize,
  vec3Scale,
  vec3TransformDirection,
} from "@effect-three/math/math";
import { NOTHING, PAIR_SIZE, WHOLE } from "@effect-three/numbers";
import type { createMesh } from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";

import { HelperLines } from "./helper-lines.ts";
import { helperGeometry, plainLine, pointRows, tintOf, writeRows } from "./parts.ts";
import type { HelperColor, LineHandle, Point } from "./parts.ts";

type WatchedMesh = ReturnType<typeof createMesh>;

type WatchedRows = Readonly<WatchedMesh["geometry"]["attributes"][string]>;

/** @hime5 effect-three.helpers.vertex-vectors.options */
interface VectorOptions {
  readonly size?: number;
  readonly color?: HelperColor;
}

/** @hime5 effect-three.helpers.vertex-vectors.vector-plan */
interface VectorPlan {
  readonly name: string;
  readonly size: number;
  readonly color: HelperColor;
  readonly turn: (vector: Point, place: WatchedMesh["matrixWorld"]) => Point;
}

/** @hime5 effect-three.helpers.vertex-vectors.handle */
interface VertexVectorsHelper extends LineHandle {
  readonly object: WatchedMesh;
  size: number;
  readonly update: () => void;
}

const rowsNamed = (object: WatchedMesh, name: string): Option.Option<WatchedRows> =>
  object.geometry.getAttribute(name);

const countOf = (object: WatchedMesh, name: string): number =>
  Option.match(rowsNamed(object, name), { onNone: () => NOTHING, onSome: ({ count }) => count });

class VertexVectorsHelperImpl extends HelperLines implements VertexVectorsHelper {
  public readonly object: WatchedMesh;
  public size: number;
  readonly #plan: VectorPlan;

  public constructor(object: WatchedMesh, plan: VectorPlan) {
    const ends = EffArray.makeBy(countOf(object, plan.name) * PAIR_SIZE, () => vec3());
    super("line-segments", helperGeometry(ends), plainLine({ color: tintOf(plan.color) }));
    this.object = object;
    this.size = plan.size;
    this.#plan = plan;
    this.matrixAutoUpdate = false;
    this.update();
  }

  #endsAt(places: WatchedRows, vectors: WatchedRows, vertex: number): readonly Point[] {
    const { matrixWorld } = this.object;
    const start = createVec3().fromBufferAttribute(places, vertex).applyMatrix4(matrixWorld);
    const vector = createVec3().fromBufferAttribute(vectors, vertex);
    const along = vec3Scale(this.#plan.turn(vector, matrixWorld), this.size);
    return [start, vec3Add(along, start)];
  }

  public update(): void {
    this.object.updateMatrixWorld(true);
    const places = rowsNamed(this.object, "position");
    const vectors = rowsNamed(this.object, this.#plan.name);
    if (Option.isSome(places) && Option.isSome(vectors)) {
      const ends = EffArray.makeBy(places.value.count, (vertex) =>
        this.#endsAt(places.value, vectors.value, vertex),
      );
      writeRows(this.geometry, "position", pointRows(ends.flat()));
    }
  }
}

export const createVertexNormalsHelper = (
  object: WatchedMesh,
  { color = "#ff0000", size = WHOLE }: VectorOptions = {},
): VertexVectorsHelper =>
  new VertexVectorsHelperImpl(object, {
    name: "normal",
    size,
    color,
    turn: (vector, place): Point => {
      const upright = mat3NormalMatrix(place.toImmutable());
      return vec3Normalize(vec3ApplyMat3(vector, upright));
    },
  });

export const createVertexTangentsHelper = (
  object: WatchedMesh,
  { color = "#00ffff", size = WHOLE }: VectorOptions = {},
): VertexVectorsHelper =>
  new VertexVectorsHelperImpl(object, {
    name: "tangent",
    size,
    color,
    turn: (vector, place) => vec3TransformDirection(vector, place.toImmutable()),
  });
