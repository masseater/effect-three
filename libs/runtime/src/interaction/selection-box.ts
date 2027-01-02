import {
  createMat4,
  createVec3,
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3Negate,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { NOTHING, STEP } from "@effect-three/numbers";
import type {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
} from "@effect-three/spatial/cameras";
import type { createInstancedMeshHandle, createMesh } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import type { Vec3 } from "#/types.ts";

type OrthographicView = ReturnType<typeof createOrthographicCameraHandle>;

type PerspectiveView = ReturnType<typeof createPerspectiveCameraHandle>;

type SceneObject = ReturnType<typeof createMesh>["children"][number];

/** @hime5 runtime.interaction.selection-box.lens-key */
type LensKey =
  | "depthMode"
  | "matrixWorld"
  | "projectionMatrixInverse"
  | "reversedDepth"
  | "updateMatrixWorld"
  | "updateProjectionMatrix";

/** @hime5 runtime.interaction.selection-box.selection-view */
type SelectionView =
  | Readonly<Pick<OrthographicView, LensKey>>
  | Readonly<Pick<PerspectiveView, "isPerspectiveCamera" | LensKey>>;

/** @hime5 effect-three.interaction.selection-box.area */
export interface SelectionArea {
  readonly start: Vec3;
  readonly end: Vec3;
  readonly depth?: number;
}

/** @hime5 effect-three.interaction.selection-box.selection */
export interface BoxSelection {
  readonly objects: readonly SceneObject[];
  readonly instances: ReadonlyMap<SceneObject, readonly number[]>;
}

/** @hime5 effect-three.interaction.selection-box.half-space */
interface HalfSpace {
  readonly normal: Vec3;
  readonly constant: number;
}

/** @hime5 effect-three.interaction.selection-box.corners */
interface BoxCorners {
  readonly topLeft: Vec3;
  readonly topRight: Vec3;
  readonly downRight: Vec3;
  readonly downLeft: Vec3;
}

/** @hime5 effect-three.interaction.selection-box.shaped */
interface ShapedObject {
  readonly geometry: Readonly<
    Pick<ReturnType<typeof createMesh>["geometry"], "boundingSphere" | "computeBoundingSphere">
  >;
}

type InstancePlaces = Readonly<
  Pick<ReturnType<typeof createInstancedMeshHandle>, "count" | "getMatrixAt">
>;

/** @hime5 effect-three.interaction.selection-box.selectable-kinds */
const SELECTABLE_KINDS: ReadonlySet<SceneObject["kind"]> = new Set([
  "line",
  "line-loop",
  "line-segments",
  "mesh",
  "points",
  "skinned-mesh",
]);

/** @hime5 effect-three.interaction.selection-box.farthest */
const FARTHEST = 1;

/** @hime5 effect-three.interaction.selection-box.depths */
interface BoxDepths {
  readonly topLeft: number;
  readonly middle: number;
  readonly downRight: number;
}

const through = (first: Vec3, second: Vec3, third: Vec3): HalfSpace => {
  const normal = vec3Normalize(vec3Cross(vec3Sub(third, second), vec3Sub(first, second)));
  return { normal, constant: -vec3Dot(first, normal) };
};

const facingBack = ({ constant, normal }: HalfSpace): HalfSpace => ({
  normal: vec3Negate(normal),
  constant,
});

const unprojectWith =
  (view: SelectionView) =>
  (point: Vec3): Vec3 =>
    createVec3()
      .copy(point)
      .applyMatrix4(view.projectionMatrixInverse)
      .applyMatrix4(view.matrixWorld)
      .toImmutable();

const cornersAt = (
  { end, start }: SelectionArea,
  depths: BoxDepths,
  place: (point: Vec3) => Vec3,
): BoxCorners => {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x + Number.EPSILON * Number(start.x === end.x));
  const top = Math.max(start.y, end.y + Number.EPSILON * Number(start.y === end.y));
  const down = Math.min(start.y, end.y);
  return {
    topLeft: place(vec3(left, top, depths.topLeft)),
    topRight: place(vec3(right, top, depths.middle)),
    downRight: place(vec3(right, down, depths.downRight)),
    downLeft: place(vec3(left, down, depths.middle)),
  };
};

const pyramid = (view: SelectionView, area: SelectionArea): readonly HalfSpace[] => {
  const depths = { topLeft: area.start.zz, middle: NOTHING, downRight: area.end.zz };
  const { downLeft, downRight, topLeft, topRight } = cornersAt(area, depths, unprojectWith(view));
  const eye = createVec3().setFromMatrixPosition(view.matrixWorld).toImmutable();
  const depth = area.depth ?? Number.MAX_VALUE;
  const reach = (corner: Vec3): Vec3 => {
    const along = vec3Normalize(vec3Sub(corner, eye));
    return vec3Add(vec3Scale(along, depth), eye);
  };
  return [
    through(eye, topLeft, topRight),
    through(eye, topRight, downRight),
    through(downRight, downLeft, eye),
    through(downLeft, topLeft, eye),
    through(topRight, downRight, downLeft),
    facingBack(through(reach(downRight), reach(topRight), reach(topLeft))),
  ];
};

const evenDepth = (depth: number): BoxDepths => ({
  topLeft: depth,
  middle: depth,
  downRight: depth,
});

const slab = (view: SelectionView, area: SelectionArea): readonly HalfSpace[] => {
  const place = unprojectWith(view);
  const nearest = -Number(view.depthMode !== "webgpu-zero-to-one");
  const ends = [nearest, FARTHEST];
  const near = cornersAt(area, evenDepth(ends[Number(view.reversedDepth)] ?? nearest), place);
  const far = cornersAt(area, evenDepth(ends[Number(!view.reversedDepth)] ?? FARTHEST), place);
  return [
    through(near.topLeft, far.topLeft, far.topRight),
    through(near.topRight, far.topRight, far.downRight),
    through(far.downRight, far.downLeft, near.downLeft),
    through(far.downLeft, far.topLeft, near.topLeft),
    through(near.topRight, near.downRight, near.downLeft),
    facingBack(through(far.downRight, far.topRight, far.topLeft)),
  ];
};

const isInside =
  (spaces: readonly HalfSpace[]) =>
  (point: Vec3): boolean =>
    !pipe(
      spaces,
      EffArray.some(({ constant, normal }) => vec3Dot(normal, point) + constant < NOTHING),
    );

const isShaped = (object: SceneObject): object is SceneObject & ShapedObject =>
  SELECTABLE_KINDS.has(object.kind) && Predicate.hasProperty(object, "geometry");

const isInstanced = (object: SceneObject): object is InstancePlaces & SceneObject =>
  object.isInstancedMesh && Predicate.hasProperty(object, "getMatrixAt");

const centerOf = ({ geometry, matrixWorld }: SceneObject & ShapedObject): Vec3 => {
  const { center } = Option.getOrElse(geometry.boundingSphere, () =>
    geometry.computeBoundingSphere(),
  );
  return createVec3().copy(center).applyMatrix4(matrixWorld).toImmutable();
};

const instancesWithin = (
  object: InstancePlaces & SceneObject,
  contains: (point: Vec3) => boolean,
): readonly number[] => {
  const found: number[] = [];
  const place = createMat4();
  for (let index = 0; index < object.count; index += STEP) {
    object.getMatrixAt(index, place);
    const center = createVec3().setFromMatrixPosition(place).applyMatrix4(object.matrixWorld);
    if (contains(center)) {
      found.push(index);
    }
  }
  return found;
};

const spacesOf = (view: SelectionView, area: SelectionArea): readonly HalfSpace[] => {
  view.updateProjectionMatrix();
  view.updateMatrixWorld();
  if ("isPerspectiveCamera" in view) {
    return pyramid(view, area);
  }
  return slab(view, area);
};

export const selectInBox = (
  view: SelectionView,
  root: Pick<SceneObject, "traverse">,
  area: SelectionArea,
): BoxSelection => {
  const contains = isInside(spacesOf(view, area));
  const objects: SceneObject[] = [];
  const instances = new Map<SceneObject, readonly number[]>();
  root.traverse((object) => {
    if (isInstanced(object)) {
      instances.set(object, instancesWithin(object, contains));
    } else if (isShaped(object) && contains(centerOf(object))) {
      objects.push(object);
    }
  });
  return { objects, instances };
};
