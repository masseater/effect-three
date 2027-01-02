import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Order, Record as EffRecord, pipe } from "effect";
import { array, boolean, double, integer, record } from "fast-check";
import {
  BoxGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
} from "three";
import type { Object3D, Vector3 } from "three";
import {
  createMeshesFromInstancedMesh as upstreamInstances,
  createMeshesFromMultiMaterialMesh as upstreamMaterials,
  createMultiMaterialObject as upstreamLayers,
  reduceVertices as upstreamReduce,
  sortInstancedMesh as upstreamSort,
  traverseAncestorsGenerator,
  traverseGenerator,
  traverseVisibleGenerator,
} from "three/addons/utils/SceneUtils.js";

import {
  boxGeometry,
  createBufferGeometryHandle,
  createInstancedBufferAttribute,
} from "#/geometry/index.ts";
import {
  createMeshesFromInstancedMesh,
  createMeshesFromMultiMaterialMesh,
  createMultiMaterialObject,
  reduceVertices,
  sortInstancedMesh,
  walkAncestors,
  walkObjects,
  walkVisibleObjects,
} from "#/scene-tools/index.ts";
import { createGroup, createInstancedMeshHandle, createMesh } from "#/scene/index.ts";
import type { BufferGeometry as OwnGeometry, MutableObject3D, Object3DChildRef } from "#/types.ts";

/** @hime5 effect-three.test.scene-tools-parity.plan */
const PLAN = { tolerance: 1e-4, runs: 60, faces: 6, loose: 0.05, lone: 1 } as const;

/** @hime5 effect-three.test.scene-tools-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.scene-tools-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.scene-tools-parity.place */
const placeArb = record({
  x: double({ min: -4, max: 4, noNaN: true }),
  y: double({ min: -4, max: 4, noNaN: true }),
  turn: double({ min: -3, max: 3, noNaN: true }),
  isShown: boolean(),
  rank: integer({ min: 0, max: 5 }),
});

/** @hime5 effect-three.test.scene-tools-parity.case */
const caseArb = record({ places: array(placeArb, { minLength: 1, maxLength: 6 }) });

/** @hime5 effect-three.test.scene-tools-parity.placement */
interface Placement {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
  readonly isShown: boolean;
  readonly rank: number;
}

/** @hime5 effect-three.test.scene-tools-parity.plan-shape */
interface SceneCase {
  readonly places: readonly Placement[];
}

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

/** @hime5 effect-three.test.scene-tools-parity.chained */
interface ScenePair {
  readonly own: MutableObject3D;
  readonly upstream: Group;
  readonly ownLeaf: MutableObject3D;
  readonly upstreamLeaf: Object3D;
}

/** @hime5 effect-three.test.scene-tools-parity.paint */
const MATERIAL = Object.freeze(new MeshBasicMaterial());

/** @hime5 effect-three.test.scene-tools-parity.no-total */
const NO_TOTAL: Readonly<{ along: number; depth: number }> = { along: 0, depth: 0 };

const ownLink = ({ isShown, rank, turn, x, y }: Placement): MutableObject3D => {
  const mesh = createMesh(boxGeometry(), rank, { name: `${rank}`, visible: isShown });
  mesh.position.set(x, y, rank);
  return mesh.rotateY(turn);
};

const upstreamLink = ({ isShown, rank, turn, x, y }: Placement): Mesh => {
  const mesh = new Mesh(new BoxGeometry(), MATERIAL);
  mesh.position.set(x, y, rank);
  mesh.visible = isShown;
  mesh.name = `${rank}`;
  return mesh.rotateY(turn);
};

const ownChain = (
  places: readonly Placement[],
): Readonly<Record<"own" | "ownLeaf", MutableObject3D>> => {
  const own = createGroup();
  let ownLeaf: MutableObject3D = own;
  for (const place of places) {
    const link = ownLink(place);
    ownLeaf.add(link);
    ownLeaf = link;
  }
  return { own, ownLeaf };
};

const chainOf = ({ places }: SceneCase): ScenePair => {
  const upstream = new Group();
  let upstreamLeaf: Object3D = upstream;
  for (const place of places) {
    const link = upstreamLink(place);
    upstreamLeaf.add(link);
    upstreamLeaf = link;
  }
  return { ...ownChain(places), upstream, upstreamLeaf };
};

const attributeNumbers = (
  { attributes }: Pick<OwnGeometry, "attributes">,
  name: string,
): readonly number[] =>
  Option.match(EffRecord.get(attributes, name), {
    onNone: (): readonly number[] => [],
    onSome: (attribute) => [...attribute.array],
  });

const worldNumbers = (object: Object3DChildRef): readonly number[] =>
  EffArray.flatMap(({ matrixWorld }: Object3DChildRef) => [...matrixWorld.elements])(
    EffArray.fromIterable(walkObjects(object)),
  );

const upstreamNumbers = (object: Object3D): readonly number[] =>
  EffArray.flatMap(({ matrixWorld }: Object3D) => matrixWorld.elements)(
    EffArray.fromIterable(traverseGenerator(object)),
  );

const isNamedAlike = (own: Iterable<Object3DChildRef>, upstream: Iterable<Object3D>): boolean => {
  const mine = EffArray.map((object: Object3DChildRef) => object.getName())(
    EffArray.fromIterable(own),
  );
  const theirs = EffArray.map(({ name }: Object3D) => name)(EffArray.fromIterable(upstream));
  return EffArray.join(mine, " ") === EffArray.join(theirs, " ");
};

const compareWalks = (plan: SceneCase): Readonly<Record<string, boolean>> => {
  const { own, ownLeaf, upstream, upstreamLeaf } = chainOf(plan);
  const mine = reduceVertices(
    own,
    (total, { x, y, zz }) => ({ along: total.along + x * y, depth: Math.max(total.depth, zz) }),
    NO_TOTAL,
  );
  const theirs = upstreamReduce(
    upstream,
    (total: typeof NO_TOTAL, { x, y, z: depth }: Vector3) => ({
      along: total.along + x * y,
      depth: Math.max(total.depth, depth),
    }),
    NO_TOTAL,
  );
  return {
    walk: isNamedAlike(walkObjects(own), traverseGenerator(upstream)),
    visible: isNamedAlike(walkVisibleObjects(own), traverseVisibleGenerator(upstream)),
    ancestors: isNamedAlike(walkAncestors(ownLeaf), traverseAncestorsGenerator(upstreamLeaf)),
    reduce:
      Math.abs(mine.along - theirs.along) < PLAN.loose && isClose([mine.depth], [theirs.depth]),
  };
};

/** @hime5 effect-three.test.scene-tools-parity.instances */
interface InstancePair {
  readonly own: ReturnType<typeof createInstancedMeshHandle>;
  readonly upstream: InstancedMesh;
}

const shapesOf = (places: readonly Placement[]): InstancePair => {
  const ranks = Float32Array.from(places, ({ rank }) => rank);
  const shape = createBufferGeometryHandle(boxGeometry());
  const shelf = new BoxGeometry().setAttribute(
    "rank",
    new InstancedBufferAttribute(ranks, PLAN.lone),
  );
  shape.setAttribute("rank", createInstancedBufferAttribute(new Float32Array(ranks), PLAN.lone));
  return {
    own: createInstancedMeshHandle(shape, "paint", places.length),
    upstream: new InstancedMesh(shelf, MATERIAL, places.length),
  };
};

const instancesOf = ({ places }: SceneCase): InstancePair => {
  const { own, upstream } = shapesOf(places);
  own.position.set(places.length, PLAN.lone, PLAN.lone);
  upstream.position.set(places.length, PLAN.lone, PLAN.lone);
  for (const [index, { rank, turn, x, y }] of places.entries()) {
    const place = new Matrix4().makeRotationY(turn).setPosition(x, y, rank);
    upstream.setMatrixAt(index, place);
    own.setMatrixAt(index, { elements: new Float32Array(place.elements) });
    upstream.setColorAt(index, new Color(rank, x, y));
    own.setColorAt(index, { red: rank, green: x, blue: y });
  }
  return { own, upstream };
};

const compareInstances = (plan: SceneCase): Readonly<Record<string, boolean>> => {
  const { own, upstream } = instancesOf(plan);
  const ranks = EffArray.map(({ rank }: Placement) => rank)(plan.places);
  const rankOf = (index: number): number => ranks[index] ?? Number.NaN;
  const meshes = isClose(
    worldNumbers(createMeshesFromInstancedMesh(own)),
    upstreamNumbers(upstreamInstances(upstream)),
  );
  sortInstancedMesh(own, Order.mapInput(Order.Number, rankOf));
  upstreamSort(upstream, (first: number, second: number) => rankOf(first) - rankOf(second));
  const colors = Option.all([
    Option.fromUndefinedOr(own.instanceColor),
    Option.fromNullOr(upstream.instanceColor),
  ]);
  return {
    meshes,
    sortedPlaces: isClose([...own.instanceMatrix.array], [...upstream.instanceMatrix.array]),
    sortedRanks: isClose(attributeNumbers(own.geometry, "rank"), [
      ...upstream.geometry.getAttribute("rank").array,
    ]),
    sortedColors: Option.exists(colors, ([mine, theirs]) =>
      isClose([...mine.array], [...theirs.array]),
    ),
  };
};

const ownPartNumbers = (object: Pick<MutableObject3D, "children">): readonly number[] =>
  EffArray.flatMap((part: Object3DChildRef): readonly number[] =>
    reduceVertices(part, (numbers: readonly number[], { x, y, zz }) => [...numbers, x, y, zz], []),
  )(object.children);

const partNumbers = (object: Pick<Object3D, "children">): readonly number[] =>
  EffArray.flatMap((part: Object3D): readonly number[] =>
    upstreamReduce(
      part,
      (numbers: readonly number[], { x, y, z: depth }: Vector3) => [...numbers, x, y, depth],
      [],
    ),
  )(object.children);

const compareMaterials = ({ places }: SceneCase): Readonly<Record<string, boolean>> => {
  const materials = EffArray.makeBy(PLAN.faces, () => new MeshBasicMaterial());
  const upstream = upstreamMaterials(new Mesh(new BoxGeometry(), materials));
  const own = createMeshesFromMultiMaterialMesh(createMesh(boxGeometry(), materials));
  return {
    parts: isClose(
      Option.match(own, { onNone: () => [], onSome: ownPartNumbers }),
      partNumbers(upstream),
    ),
    layers:
      createMultiMaterialObject(boxGeometry(), places).children.length ===
      upstreamLayers(new BoxGeometry(), EffArray.map(() => new MeshBasicMaterial())(places))
        .children.length,
  };
};

const compare = (plan: SceneCase): Readonly<Record<string, boolean>> => ({
  ...compareWalks(plan),
  ...compareInstances(plan),
  ...compareMaterials(plan),
});

oracleProperty({
  id: "effect-three.scene-tools.matches-three",
  owns: [
    "src/scene-tools/reduce-vertices.ts#reduceVertices",
    "src/scene-tools/sort-instances.ts#sortInstancedMesh",
    "src/scene-tools/split-meshes.ts#createMeshesFromInstancedMesh",
    "src/scene-tools/split-meshes.ts#createMeshesFromMultiMaterialMesh",
    "src/scene-tools/split-meshes.ts#createMultiMaterialObject",
    "src/scene-tools/walks.ts#walkAncestors",
    "src/scene-tools/walks.ts#walkObjects",
    "src/scene-tools/walks.ts#walkVisibleObjects",
  ],
  law: {
    statement:
      "Walking a scene, reducing its vertices, splitting meshes and sorting instances give the objects of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/utils/SceneUtils.js",
    limits: "Chains of up to 6 meshes and up to 6 instances, without morph targets or skinning.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries(compare(plan))) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three scene tools", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
