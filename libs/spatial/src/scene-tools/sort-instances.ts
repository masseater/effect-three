import { STEP } from "@effect-three/numbers";
import { Array as EffArray, Predicate, Record as EffRecord, pipe } from "effect";
import type { Order } from "effect";

import type { AttributeView } from "#/buffers/index.ts";
import { deepCloneAttribute } from "#/geometry/index.ts";

const reorder = (attribute: AttributeView, order: readonly number[]): void => {
  const previous = deepCloneAttribute(attribute);
  for (const [place, instance] of order.entries()) {
    for (let component = 0; component < attribute.itemSize; component += STEP) {
      attribute.setComponent(place, component, previous.getComponent(instance, component));
    }
  }
};

/** @hime5 effect-three.scene-tools.sort-instances.sortable */
interface SortableInstances {
  readonly count: number;
  readonly geometry: Readonly<{ attributes: Readonly<Record<string, AttributeView>> }>;
  readonly instanceMatrix: AttributeView;
  readonly instanceColor: AttributeView | undefined;
}

export const sortInstancedMesh = <Instances extends SortableInstances>(
  mesh: Instances,
  order: Order.Order<number>,
): Instances => {
  const places = EffArray.makeBy(mesh.count, (index) => index);
  const sorted = EffArray.sort(places, order);
  const instanced = pipe(
    [...EffRecord.values(mesh.geometry.attributes), mesh.instanceMatrix, mesh.instanceColor],
    EffArray.filter(Predicate.isNotUndefined),
    EffArray.filter(({ stepMode }) => stepMode === "instance"),
  );
  for (const attribute of instanced) {
    reorder(attribute, sorted);
    Object.assign(attribute, { needsUpdate: true });
  }
  return mesh;
};
