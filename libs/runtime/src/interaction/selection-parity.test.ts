import {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
} from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createGroup, createInstancedMeshHandle, createMesh } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { array, boolean, integer, record } from "fast-check";
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import { SelectionBox } from "three/addons/interactive/SelectionBox.js";

import type { Vec3 } from "#/types.ts";

import { selectInBox } from "./index.ts";

/** @hime5 effect-three.test.selection-parity.plan */
const PLAN = {
  runs: 80,
  step: 3.7,
  edge: 10.3,
  depth: 9.1,
  distance: 11.3,
  near: 0.5,
  far: 40,
  fov: 50,
  span: 7,
  aspect: 1,
} as const;

/** @hime5 effect-three.test.selection-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.selection-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.selection-parity.spot */
const spotArb = record({
  x: integer({ min: -9, max: 9 }),
  y: integer({ min: -9, max: 9 }),
  zz: integer({ min: -20, max: 10 }),
});

/** @hime5 effect-three.test.selection-parity.case */
const caseArb = record({
  spots: array(spotArb, { minLength: 1, maxLength: 10 }),
  start: spotArb,
  end: spotArb,
  isFlat: boolean(),
  isShallow: boolean(),
});

/** @hime5 effect-three.test.selection-parity.plan-shape */
interface SelectionCase {
  readonly spots: readonly Vec3[];
  readonly start: Vec3;
  readonly end: Vec3;
  readonly isFlat: boolean;
  readonly isShallow: boolean;
}

const cornerOf = ({ x, y }: Vec3): Vec3 => ({ x: x / PLAN.edge, y: y / PLAN.edge, zz: PLAN.near });

const spotOf = ({ x, y, zz }: Vec3): Vec3 => ({
  x: x / PLAN.step,
  y: y / PLAN.step,
  zz: zz / PLAN.step,
});

const pointOf = ({ x, y, zz }: Vec3): Vector3 => new Vector3(x, y, zz);

/** @hime5 effect-three.test.selection-parity.chosen */
interface Chosen {
  readonly names: string;
  readonly instances: string;
}

/** @hime5 runtime.interaction.selection-parity-test.view */
type View =
  | ReturnType<typeof createOrthographicCameraHandle>
  | ReturnType<typeof createPerspectiveCameraHandle>;

const viewOf = (isFlat: boolean): View => {
  const { distance, far, fov, near, span } = PLAN;
  const position = { x: 0, y: 0, zz: distance };
  if (isFlat) {
    return createOrthographicCameraHandle({
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near,
      far,
      position,
    });
  }
  return createPerspectiveCameraHandle({ fov, near, far, position });
};

const upstreamView = (isFlat: boolean): OrthographicCamera | PerspectiveCamera => {
  const { distance, far, fov, near, span } = PLAN;
  let view: OrthographicCamera | PerspectiveCamera = new PerspectiveCamera(
    fov,
    PLAN.aspect,
    near,
    far,
  );
  if (isFlat) {
    view = new OrthographicCamera(-span, span, span, -span, near, far);
  }
  view.position.setZ(distance);
  return view;
};

const depthOf = (isShallow: boolean): number => {
  if (isShallow) {
    return PLAN.depth;
  }
  return Number.MAX_VALUE;
};

const ownChoice = ({ end, isFlat, isShallow, spots, start }: SelectionCase): Chosen => {
  const root = createGroup();
  const crowd = createInstancedMeshHandle(boxGeometry(), "paint", spots.length);
  for (const [index, spot] of spots.entries()) {
    const position = spotOf(spot);
    root.add(createMesh(boxGeometry(), "paint", { name: `${index}`, position }));
    const place = new Matrix4().makeTranslation(position.x, position.y, position.zz);
    crowd.setMatrixAt(index, { elements: new Float32Array(place.elements) });
  }
  root.add(crowd).updateMatrixWorld();
  const { objects, instances } = selectInBox(viewOf(isFlat), root, {
    start: cornerOf(start),
    end: cornerOf(end),
    depth: depthOf(isShallow),
  });
  return {
    names: EffArray.join(
      EffArray.map((object: (typeof objects)[number]) => object.getName())(objects),
      " ",
    ),
    instances: EffArray.join(EffArray.map(String)([...instances.values()].flat()), " "),
  };
};

const upstreamScene = (spots: readonly Vec3[]): Scene => {
  const crowd = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), spots.length);
  const root = new Scene();
  for (const [index, spot] of spots.entries()) {
    const mesh = new Mesh(new BoxGeometry(), crowd.material);
    mesh.name = `${index}`;
    mesh.position.copy(pointOf(spotOf(spot)));
    root.add(mesh);
    crowd.setMatrixAt(index, new Matrix4().setPosition(mesh.position));
  }
  root.add(crowd).updateMatrixWorld();
  return root;
};

const upstreamChoice = ({ end, isFlat, isShallow, spots, start }: SelectionCase): Chosen => {
  const box = new SelectionBox(upstreamView(isFlat), upstreamScene(spots), depthOf(isShallow));
  const found = box.select(pointOf(cornerOf(start)), pointOf(cornerOf(end)));
  return {
    names: EffArray.join(EffArray.map(({ name }: Mesh) => name)(found), " "),
    instances: EffArray.join(EffArray.map(String)(EffRecord.values(box.instances).flat()), " "),
  };
};

const compare = (plan: SelectionCase): Readonly<Record<string, boolean>> => {
  const own = ownChoice(plan);
  const upstream = upstreamChoice(plan);
  return {
    names: own.names === upstream.names,
    instances: own.instances === upstream.instances,
  };
};

oracleProperty({
  id: "effect-three.interaction.selection-matches-three",
  owns: ["src/interaction/selection-box.ts#selectInBox"],
  law: {
    statement:
      "Selecting objects and instances with a screen box gives the results of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/interactive/SelectionBox.js",
    limits: "Up to 10 boxes on a grid, seen by one camera of each kind.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three selection", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
