import type { clipToJson } from "@effect-three/runtime/animation";
import type {
  createInstancedMeshHandle,
  createLod,
  createMesh,
  createSprite,
} from "@effect-three/spatial/scene";
import { Array as EffArray, Effect, Option, Predicate, pipe } from "effect";

import type { PictureWriter } from "#/scene-json/index.ts";
import { IoFormatError } from "#/types.ts";

import { cameraFields, cameraType } from "./camera-json.ts";
import type { LensCamera } from "./camera-json.ts";
import { lightFields, lightType } from "./light-json.ts";
import type { Light } from "./light-json.ts";
import { nodeFields } from "./object-fields.ts";
import type { InstancesSchema, LevelsSchema, SceneNode } from "./object-fields.ts";
import { sceneFields } from "./scene-fields.ts";
import type { SceneRoot } from "./scene-fields.ts";
import { createShelves } from "./shelves.ts";
import type { ShelfStore } from "./shelves.ts";

type DrawnNode = ReturnType<typeof createMesh>;

type InstancedNode = ReturnType<typeof createInstancedMeshHandle>;

type LodNode = ReturnType<typeof createLod>;

type SpriteNode = ReturnType<typeof createSprite>;

type ChildRef = SceneNode["children"][number];

/** @hime5 effect-three.io.object-json.object-writer.options */
export interface ObjectJsonOptions {
  readonly animations?: readonly Parameters<typeof clipToJson>[0][];
  readonly writePicture?: PictureWriter;
}

/** @hime5 effect-three.io.object-json.object-writer.node-types */
const NODE_TYPES: Readonly<Partial<Record<SceneNode["kind"], string>>> = {
  object: "Object3D",
  scene: "Scene",
  group: "Group",
  bone: "Bone",
  mesh: "Mesh",
  "instanced-mesh": "InstancedMesh",
  lod: "LOD",
  line: "Line",
  "line-loop": "LineLoop",
  "line-segments": "LineSegments",
  points: "Points",
  sprite: "Sprite",
};

const isNode = (child: ChildRef): child is SceneNode => "userData" in child;

const isLight = (node: ChildRef): node is Light => "lightKind" in node;

const isLens = (node: ChildRef): node is LensCamera =>
  "isPerspectiveCamera" in node || "isOrthographicCamera" in node;

const isSceneRoot = (node: ChildRef): node is SceneRoot => "environment" in node;

const isInstanced = (node: ChildRef): node is InstancedNode => "instanceMatrix" in node;

const isLod = (node: ChildRef): node is LodNode => "levels" in node;

const isSprite = (node: ChildRef): node is SpriteNode => "center" in node;

const isDrawn = (node: ChildRef): node is DrawnNode => "geometry" in node;

const refuse = (reason: string): IoFormatError =>
  IoFormatError.make({ format: "object json", reason });

const nodeType = (node: SceneNode): Effect.Effect<string, IoFormatError> => {
  if (isLight(node)) {
    return Effect.succeed(lightType(node));
  }
  if (isLens(node)) {
    return Effect.succeed(cameraType(node));
  }
  return Option.fromUndefinedOr(NODE_TYPES[node.kind]).pipe(
    Effect.fromOption,
    Effect.mapError(() => refuse(`an object of the kind ${node.kind} cannot be written`)),
  );
};

const materialField = (
  material: unknown,
  shelves: ShelfStore,
): Effect.Effect<string | readonly string[], IoFormatError> => {
  if (EffArray.isArray(material)) {
    return Effect.forEach(material, (layer: unknown) => shelves.storeMaterial(layer), {
      concurrency: 1,
    });
  }
  return shelves.storeMaterial(material);
};

const cellsJson = (
  cells: InstancedNode["instanceMatrix"],
): (typeof InstancesSchema.Encoded)["instanceMatrix"] => ({
  ...cells.toJson(),
  array: [...cells.array],
});

const instancesJson = ({
  count,
  instanceMatrix,
  instanceColor,
}: InstancedNode): typeof InstancesSchema.Encoded => ({
  count,
  instanceMatrix: cellsJson(instanceMatrix),
  ...Option.match(Option.fromUndefinedOr(instanceColor), {
    onNone: () => ({}),
    onSome: (tints) => ({ instanceColor: cellsJson(tints) }),
  }),
});

const countJson = (node: DrawnNode): Partial<typeof InstancesSchema.Encoded> => {
  if (isInstanced(node)) {
    return instancesJson(node);
  }
  if (node.kind === "mesh") {
    return { count: node.count };
  }
  return {};
};

const drawnFields = Effect.fn(function* drawnFields(node: DrawnNode, shelves: ShelfStore) {
  const material = yield* materialField(node.material, shelves);
  if (isSprite(node)) {
    return { material, center: [node.center.x, node.center.y], count: node.count };
  }
  return { ...countJson(node), geometry: shelves.storeGeometry(node.geometry), material };
});

const levelsJson = ({ autoUpdate, transition, levels }: LodNode): typeof LevelsSchema.Encoded => ({
  autoUpdate,
  transition,
  levels: pipe(
    levels,
    EffArray.flatMap(({ object, distance, hysteresis }) => {
      if (isNode(object)) {
        return [{ object: object.uuid, distance, hysteresis }];
      }
      return [];
    }),
  ),
});

const spotPicture = Effect.fn(function* spotPicture(node: Light, shelves: ShelfStore) {
  const { map } = node.beam;
  if (Predicate.isUndefined(map)) {
    return {};
  }
  const id = yield* shelves.storeTexture(map);
  return { map: id };
});

const placedFields = Effect.fn(function* placedFields(node: SceneNode, shelves: ShelfStore) {
  if (isSceneRoot(node)) {
    return yield* sceneFields(node, shelves);
  }
  if (isLod(node)) {
    return levelsJson(node);
  }
  if (isDrawn(node)) {
    return yield* drawnFields(node, shelves);
  }
  return {};
});

const ownFields = Effect.fn(function* ownFields(node: SceneNode, shelves: ShelfStore) {
  if (isLight(node)) {
    const picture = yield* spotPicture(node, shelves);
    return { ...lightFields(node), ...picture };
  }
  if (isLens(node)) {
    return cameraFields(node);
  }
  return yield* placedFields(node, shelves);
});

/** @hime5 effect-three.io.object-json.object-writer.written */
interface WrittenObject extends ReturnType<typeof nodeFields> {
  readonly children?: readonly WrittenObject[];
}

const nodeJson: (
  node: SceneNode,
  shelves: ShelfStore,
) => Effect.Effect<WrittenObject, IoFormatError> = Effect.fn(function* writeNode(node, shelves) {
  const type = yield* nodeType(node);
  const own = yield* ownFields(node, shelves);
  const children = yield* Effect.forEach(
    pipe(node.children, EffArray.filter(isNode)),
    (child) => nodeJson(child, shelves),
    { concurrency: 1 },
  );
  const fields = { ...nodeFields(node, type), ...own };
  if (EffArray.isReadonlyArrayNonEmpty(children)) {
    return { ...fields, children };
  }
  return fields;
});

const clipsJson = Effect.fn(function* clipsJson(
  { animations = [] }: ObjectJsonOptions,
  shelves: ShelfStore,
) {
  const ids = yield* Effect.forEach(animations, (clip) => shelves.storeClip(clip), {
    concurrency: 1,
  });
  if (EffArray.isReadonlyArrayNonEmpty(ids)) {
    return { animations: ids };
  }
  return {};
});

export const objectToJson: (
  node: SceneNode,
  options?: ObjectJsonOptions,
) => Effect.Effect<ReturnType<ShelfStore["toJson"]>, IoFormatError> = Effect.fn(
  function* objectToJson(node: SceneNode, options: ObjectJsonOptions = {}) {
    const shelves = createShelves(options.writePicture);
    const written = yield* nodeJson(node, shelves);
    const clips = yield* clipsJson(options, shelves);
    return {
      metadata: { version: 4.7, type: "Object", generator: "Object3D.toJSON" },
      ...shelves.toJson(),
      object: { ...written, ...clips },
    };
  },
);
