import { COLOR_CHANNELS } from "@effect-three/numbers";
import { createInstancedBufferAttribute } from "@effect-three/spatial/geometry";
import {
  createBone,
  createGroup,
  createInstancedMeshHandle,
  createLine,
  createLineLoop,
  createLineSegments,
  createLod,
  createMesh,
  createObject3D,
  createPoints,
  createSprite,
} from "@effect-three/spatial/scene";
import { Effect, Option, Predicate, Record as EffRecord, Schema } from "effect";

import { IoFormatError } from "#/types.ts";

import type { FileParts } from "./file-parts.ts";
import { readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";
import { STAGE_READERS } from "./light-json.ts";
import { InstancesSchema } from "./object-fields.ts";
import type { SceneNode } from "./object-fields.ts";
import { readScene } from "./scene-fields.ts";

const readNode = readerOf("object json");

/** @hime5 effect-three.io.object-json.node-reader.material-slot */
const MaterialSlotSchema = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

/** @hime5 effect-three.io.object-json.node-reader.drawn */
const DrawnSchema = Schema.Struct({ geometry: Schema.String, material: MaterialSlotSchema });

/** @hime5 effect-three.io.object-json.node-reader.sprite */
const SpriteSchema = Schema.Struct({
  material: MaterialSlotSchema,
  center: Schema.Tuple([Schema.Finite, Schema.Finite]).pipe(Schema.optionalKey),
});

const findPart = <Part>(
  parts: Readonly<Record<string, Part>>,
  id: string,
): Effect.Effect<Part, IoFormatError> =>
  Effect.fromOption(EffRecord.get(parts, id)).pipe(
    Effect.mapError(() =>
      IoFormatError.make({ format: "object json", reason: `the part ${id} is not in the file` }),
    ),
  );

const findMaterial = (
  { materials }: FileParts,
  slot: typeof MaterialSlotSchema.Type,
): Effect.Effect<object, IoFormatError> => {
  if (Predicate.isString(slot)) {
    return findPart(materials, slot);
  }
  return Effect.forEach(slot, (id) => findPart(materials, id), { concurrency: 1 });
};

const drawnReader =
  (parts: FileParts) =>
  (
    make: (geometry: FileParts["geometries"][string], material: object) => SceneNode,
  ): JsonReader<SceneNode> =>
    Effect.fn(function* readDrawn(source) {
      const slots = yield* readNode(DrawnSchema, (fields) => fields)(source);
      const geometry = yield* findPart(parts.geometries, slots.geometry);
      const material = yield* findMaterial(parts, slots.material);
      return make(geometry, material);
    });

const instancedReader = (parts: FileParts): JsonReader<SceneNode> =>
  Effect.fn(function* readInstanced(source) {
    const slots = yield* readNode(DrawnSchema, (fields) => fields)(source);
    const instances = yield* readNode(InstancesSchema, (fields) => fields)(source);
    const geometry = yield* findPart(parts.geometries, slots.geometry);
    const material = yield* findMaterial(parts, slots.material);
    const mesh = createInstancedMeshHandle(geometry, material, instances.count);
    mesh.instanceMatrix.array.set(instances.instanceMatrix.array);
    mesh.instanceColor = Option.fromUndefinedOr(instances.instanceColor).pipe(
      Option.map(({ array }) =>
        createInstancedBufferAttribute(Float32Array.from(array), COLOR_CHANNELS),
      ),
      Option.getOrUndefined,
    );
    return mesh;
  });

const spriteReader = (parts: FileParts): JsonReader<SceneNode> =>
  Effect.fn(function* readSprite(source) {
    const { material, center = [] } = yield* readNode(SpriteSchema, (fields) => fields)(source);
    const look = yield* findMaterial(parts, material);
    const sprite = createSprite(look);
    const [x = sprite.center.x, y = sprite.center.y] = center;
    Object.assign(sprite.center, { x, y });
    return sprite;
  });

const plain =
  (make: () => SceneNode): JsonReader<SceneNode> =>
  () =>
    Effect.sync(make);

export const nodeReaders = (parts: FileParts): Readonly<Record<string, JsonReader<SceneNode>>> => {
  const drawn = drawnReader(parts);
  const points = drawn((geometry, material) => createPoints(geometry, material));
  return {
    ...STAGE_READERS,
    Object3D: plain(() => createObject3D()),
    Group: plain(() => createGroup()),
    Bone: plain(() => createBone()),
    LOD: plain(() => createLod()),
    Scene: readScene(parts.textures),
    Mesh: drawn((geometry, material) => createMesh(geometry, material)),
    InstancedMesh: instancedReader(parts),
    Line: drawn((geometry, material) => createLine(geometry, material)),
    LineLoop: drawn((geometry, material) => createLineLoop(geometry, material)),
    LineSegments: drawn((geometry, material) => createLineSegments(geometry, material)),
    Points: points,
    PointCloud: points,
    Sprite: spriteReader(parts),
  };
};
