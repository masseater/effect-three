import type { createObject3D } from "@effect-three/spatial/scene";
import { Option, Predicate, Record as EffRecord, Schema, Struct } from "effect";

import { SpacePoint, TurnList } from "#/scene-json/index.ts";

/** @hime5 effect-three.io.object-json.object-fields.node */
export type SceneNode = ReturnType<typeof createObject3D>;

/** @hime5 effect-three.io.object-json.object-fields.switch */
const Switch = Schema.optionalKey(Schema.Boolean);

/** @hime5 effect-three.io.object-json.object-fields.flags */
const FLAGS = {
  name: Schema.optionalKey(Schema.String),
  castShadow: Switch,
  receiveShadow: Switch,
  visible: Switch,
  frustumCulled: Switch,
  renderOrder: Schema.optionalKey(Schema.Finite),
  matrixAutoUpdate: Switch,
  matrixWorldAutoUpdate: Switch,
  userData: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optionalKey),
};

/** @hime5 effect-three.io.object-json.object-fields.spot */
const SpotSlot = Schema.optionalKey(SpacePoint);

/** @hime5 effect-three.io.object-json.object-fields.cells */
const CellsSchema = Schema.Array(Schema.Finite);

/** @hime5 effect-three.io.object-json.object-fields.schema */
export const ObjectFieldsSchema = Schema.Struct({
  ...FLAGS,
  uuid: Schema.optionalKey(Schema.String),
  layers: Schema.optionalKey(Schema.Finite),
  matrix: Schema.optionalKey(CellsSchema),
  up: SpotSlot,
  pivot: SpotSlot,
  position: SpotSlot,
  scale: SpotSlot,
  quaternion: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]).pipe(
    Schema.optionalKey,
  ),
  rotation: Schema.optionalKey(TurnList),
});

type ObjectFields = typeof ObjectFieldsSchema.Type;

type WrittenFields = typeof ObjectFieldsSchema.Encoded;

type Spot = typeof SpacePoint.Type;

const pointCells = ({ x, y, zz }: Spot): readonly [number, number, number] => [x, y, zz];

const placeByMatrix = (
  node: SceneNode,
  cells: readonly number[],
  pivot: Option.Option<Spot>,
): void => {
  node.matrix.elements.set(cells);
  if (!node.matrixAutoUpdate) {
    return;
  }
  node.matrix.decompose(node.position, node.quaternion, node.scale);
  if (Option.isSome(pivot)) {
    node.position.copy(pivot.value).applyMatrix4(node.matrix).sub(pivot.value);
  }
};

const placeByParts = (node: SceneNode, fields: ObjectFields): void => {
  node.position.copy(fields.position ?? node.position);
  node.scale.copy(fields.scale ?? node.scale);
  node.rotation.copy(fields.rotation ?? node.rotation);
  if (Predicate.isNotUndefined(fields.quaternion)) {
    const [x, y, zz, ww] = fields.quaternion;
    node.quaternion.copy({ x, y, zz, ww });
  }
};

const placeNode = (node: SceneNode, fields: ObjectFields): void => {
  const { matrix, pivot, up = node.up } = fields;
  node.pivot = Option.fromUndefinedOr(pivot);
  node.up.copy(up);
  if (Predicate.isUndefined(matrix)) {
    placeByParts(node, fields);
    return;
  }
  placeByMatrix(node, matrix, node.pivot);
};

export const fillNode = <Node extends SceneNode>(node: Node, fields: ObjectFields): Node => {
  Object.assign(node, Struct.pick(fields, Struct.keys(FLAGS)));
  node.uuid = fields.uuid ?? node.uuid;
  node.layers.mask = fields.layers ?? node.layers.mask;
  placeNode(node, fields);
  return node;
};

const pivotJson = ({ pivot }: SceneNode): Pick<WrittenFields, "pivot"> =>
  Option.match(pivot, {
    onNone: () => ({}),
    onSome: (point) => ({ pivot: pointCells(point) }),
  });

const notesJson = ({ userData }: SceneNode): Pick<WrittenFields, "userData"> => {
  if (EffRecord.isEmptyRecord(userData)) {
    return {};
  }
  return { userData };
};

/** @hime5 effect-three.io.object-json.object-fields.written */
export interface WrittenNode extends WrittenFields {
  readonly type: string;
  readonly static: boolean;
}

export const nodeFields = (node: SceneNode, type: string): WrittenNode => ({
  uuid: node.uuid,
  type,
  ...Struct.pick(node, [
    "name",
    "castShadow",
    "receiveShadow",
    "visible",
    "frustumCulled",
    "renderOrder",
  ]),
  static: false,
  ...Struct.pick(node, ["matrixAutoUpdate", "matrixWorldAutoUpdate"]),
  ...notesJson(node),
  layers: node.layers.mask,
  matrix: [...node.matrix.elements],
  up: pointCells(node.up),
  ...pivotJson(node),
});

/** @hime5 effect-three.io.object-json.object-fields.levels */
export const LevelsSchema = Schema.Struct({
  autoUpdate: Switch,
  transition: Switch,
  levels: Schema.Struct({
    object: Schema.String,
    distance: Schema.Finite,
    hysteresis: Schema.optionalKey(Schema.Finite),
  }).pipe(Schema.Array),
});

/** @hime5 effect-three.io.object-json.object-fields.number-cells */
const NumberCellsSchema = Schema.Struct({ array: CellsSchema });

/** @hime5 effect-three.io.object-json.object-fields.instances */
export const InstancesSchema = Schema.Struct({
  count: Schema.Finite,
  instanceMatrix: NumberCellsSchema,
  instanceColor: Schema.optionalKey(NumberCellsSchema),
});
