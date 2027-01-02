import { mat4Multiply, vec3, vec4ApplyMat4 } from "@effect-three/math/math";
import { NOTHING } from "@effect-three/numbers";
import { computeBoundingSphere } from "@effect-three/spatial/geometry";
import { Array as EffArray, Number as EffNumber, Option, Order, Predicate } from "effect";

import type { DrawOrder, SortedDraw, Vec3 } from "#/renderer/contract.ts";
import { isTransmissive } from "#/renderer/material-transparency.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import type { CameraState } from "#/types.ts";

/** @hime5 effect-three.renderer.draw-order.centers */
const CENTERS = new WeakMap<object, Vec3>();

const centerOf = ({ geometry, geometryKey }: SceneDrawItem): Vec3 =>
  CENTERS.getOrInsertComputed(
    geometryKey ?? geometry,
    () =>
      geometry.boundingSphere.pipe(Option.getOrElse(() => computeBoundingSphere(geometry))).center,
  );

const isBlended = ({ material }: SceneDrawItem): boolean =>
  material.transparent || isTransmissive(material) || Option.isSome(material.hooks.backdropNode);

const withSide =
  (side: SceneDrawItem["material"]["side"]) =>
  (item: SceneDrawItem): SceneDrawItem => ({ ...item, material: { ...item.material, side } });

const needsTwoPasses = ({ material }: SceneDrawItem): boolean =>
  material.side === "double" && !material.forceSinglePass;

const showsBothSides = (item: SceneDrawItem): boolean =>
  needsTwoPasses(item) && isTransmissive(item.material);

const facingPasses = (item: SceneDrawItem): readonly SceneDrawItem[] => {
  if (showsBothSides(item)) {
    return [withSide("front")(item)];
  }
  if (item.material.transparent && needsTwoPasses(item)) {
    return [withSide("back")(item), withSide("front")(item)];
  }
  return [item];
};

export const splitSides = (sorted: readonly SceneDrawItem[]): readonly SceneDrawItem[] => {
  const solid: SceneDrawItem[] = [];
  const behind: SceneDrawItem[] = [];
  const blended: SceneDrawItem[] = [];
  for (const item of sorted) {
    if (isBlended(item)) {
      blended.push(...facingPasses(item));
    } else {
      solid.push(item);
    }
    if (showsBothSides(item)) {
      behind.push(withSide("back")(item));
    }
  }
  return [...solid, ...behind, ...blended];
};

const clipDepthOf = (item: SceneDrawItem, camera: CameraState): number => {
  const toClip = mat4Multiply(
    mat4Multiply(camera.projectionMatrix, camera.viewMatrix),
    item.modelMatrix,
  );
  return vec4ApplyMat4({ ...vec3(), ...centerOf(item), ww: 1 }, toClip).zz;
};

/** @hime5 effect-three.renderer.draw-order.placed */
interface PlacedDraw {
  readonly item: SceneDrawItem;
  readonly depth: number;
}

const sortedDraw = ({ item, depth }: PlacedDraw): SortedDraw => {
  const { groupOrder = NOTHING, renderOrder, sourceObject: object, material } = item;
  return { groupOrder, renderOrder, depth, object, material };
};

const BY_REQUEST: Order.Order<PlacedDraw> = Order.combine(
  Order.mapInput(Order.Number, ({ item }: PlacedDraw) => item.groupOrder ?? NOTHING),
  Order.mapInput(Order.Number, ({ item }: PlacedDraw) => item.renderOrder),
);

const NEAR_FIRST: Order.Order<PlacedDraw> = Order.mapInput(
  Order.Number,
  ({ depth }: PlacedDraw) => depth,
);

/** @hime5 effect-three.renderer.draw-order.default-order */
const DEFAULT_ORDER = {
  solid: Order.combine(BY_REQUEST, NEAR_FIRST),
  blended: Order.combine(BY_REQUEST, Order.flip(NEAR_FIRST)),
};

const arranged = (
  draws: readonly PlacedDraw[],
  { isSorted = true, ...sorts }: DrawOrder,
  list: keyof typeof DEFAULT_ORDER,
): readonly PlacedDraw[] => {
  if (!isSorted) {
    return draws;
  }
  const { [list]: chosen } = sorts;
  if (Predicate.isUndefined(chosen)) {
    return EffArray.sort(draws, DEFAULT_ORDER[list]);
  }
  return EffArray.sort(
    draws,
    Order.make<PlacedDraw>((left, right) =>
      EffNumber.sign(chosen(sortedDraw(left), sortedDraw(right))),
    ),
  );
};

export const sortDrawItems = (
  items: readonly SceneDrawItem[],
  camera: CameraState,
  order: DrawOrder = {},
): readonly SceneDrawItem[] => {
  const placed = EffArray.map((item: SceneDrawItem) => ({
    item,
    depth: clipDepthOf(item, camera),
  }))(items);
  const solid: PlacedDraw[] = [];
  const blended: PlacedDraw[] = [];
  for (const draw of placed) {
    if (isBlended(draw.item)) {
      blended.push(draw);
    } else {
      solid.push(draw);
    }
  }
  return EffArray.map(({ item }: PlacedDraw) => item)([
    ...arranged(solid, order, "solid"),
    ...arranged(blended, order, "blended"),
  ]);
};
