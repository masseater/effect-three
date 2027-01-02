import { quatFromEuler, vec3 } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, pipe } from "effect";
import { array, boolean, constantFrom, double, integer, record } from "fast-check";
import {
  BoxGeometry,
  Euler,
  Group,
  LOD,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from "three";

import { boxGeometry } from "#/geometry/index.ts";
import { createGroup, createLod, createMesh, createObject3D } from "#/scene/index.ts";
import type { MutableObject3D, Object3DChildRef } from "#/types.ts";

import { createPerspectiveCameraHandle } from "./index.ts";

/** @hime5 effect-three.test.object-parity.lean */
const LEAN = { x: 0.071, zz: 0.137 } as const;

/** @hime5 effect-three.test.object-parity.plan */
const OBJECT_PLAN = {
  tolerance: 2e-3,
  runs: 400,
  reach: 31,
  grain: 8,
  operations: 24,
  lastNode: 4,
  largest: 2,
  smallest: 0.5,
} as const;

/** @hime5 effect-three.test.object-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.object-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

type EulerOrderName = MutableObject3D["rotation"]["order"];

/** @hime5 effect-three.test.object-parity.operation */
interface Operation {
  readonly kind: string;
  readonly target: number;
  readonly other: number;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly size: number;
  readonly flag: boolean;
  readonly order: EulerOrderName;
}

type OwnNode = Readonly<
  Pick<
    MutableObject3D,
    | "children"
    | "getParent"
    | "matrix"
    | "matrixWorldNeedsUpdate"
    | "name"
    | "position"
    | "quaternion"
    | "rotation"
    | "scale"
    | "traverse"
    | "visible"
  >
>;

/** @hime5 effect-three.test.object-parity.own-tree */
interface OwnTree {
  readonly node: (index: number) => MutableObject3D;
  readonly read: () => readonly unknown[];
}

/** @hime5 effect-three.test.object-parity.upstream-tree */
interface UpstreamTree {
  readonly node: (index: number) => Object3D;
  readonly read: () => readonly unknown[];
}

/** @hime5 effect-three.test.object-parity.tree-pair */
interface TreePair {
  readonly own: OwnTree;
  readonly upstream: UpstreamTree;
}

/** @hime5 effect-three.test.object-parity.reach */
const reach = integer({ min: -OBJECT_PLAN.reach, max: OBJECT_PLAN.reach }).map(
  (step) => step / OBJECT_PLAN.grain,
);

/** @hime5 effect-three.test.object-parity.node-slot */
const nodeSlot = integer({ min: 0, max: OBJECT_PLAN.lastNode });

/** @hime5 effect-three.test.object-parity.event-types */
const EVENT_TYPES = ["added", "removed", "childadded", "childremoved", "dispose"] as const;

const nameOf = (node: Option.Option<Object3DChildRef>): string =>
  Option.match(node, { onNone: () => "none", onSome: (known) => known.getName() });

const turnOf = (quaternion: readonly number[]): readonly number[] =>
  EffArray.flatMap((left: number) => EffArray.map((right: number) => left * right)(quaternion))(
    quaternion,
  );

const ownState = (node: OwnNode): readonly unknown[] => {
  const family: unknown[] = [];
  node.traverse((entry) => {
    family.push(entry.getName(), ...entry.matrixWorld.elements);
  });
  const turned = quatFromEuler(node.rotation);
  return [
    [...node.matrix.elements],
    family,
    [node.position.x, node.position.y, node.position.zz],
    turnOf([node.quaternion.x, node.quaternion.y, node.quaternion.zz, node.quaternion.ww]),
    [Math.abs(turned.x), Math.abs(turned.y), Math.abs(turned.zz), Math.abs(turned.ww)],
    [node.scale.x, node.scale.y, node.scale.zz, node.rotation.order],
    [node.name, node.visible, node.matrixWorldNeedsUpdate, node.children.length],
    nameOf(node.getParent()),
  ];
};

const ownTree = (): OwnTree => {
  const events: string[] = [];
  const nodes = [
    createObject3D({ name: "first" }),
    createGroup({ name: "second" }),
    createMesh(boxGeometry(), "", { name: "third" }),
    createPerspectiveCameraHandle({ name: "fourth" }),
    createLod({ name: "fifth" }),
  ];
  for (const node of nodes) {
    for (const type of EVENT_TYPES) {
      node.addEventListener(type, ({ child, target }) => {
        events.push(`${type} ${target.getName()} ${nameOf(Option.fromUndefinedOr(child))}`);
      });
    }
  }
  return {
    node: (index) => nodes[index] ?? createObject3D(),
    read: () => [EffArray.map(ownState)(nodes), events],
  };
};

const upstreamState = (node: Readonly<Object3D>): readonly unknown[] => {
  const family: unknown[] = [];
  node.traverse((entry) => {
    family.push(entry.name, ...entry.matrixWorld.elements);
  });
  const turned = new Quaternion().setFromEuler(node.rotation);
  return [
    [...node.matrix.elements],
    family,
    node.position.toArray(),
    turnOf(node.quaternion.toArray()),
    EffArray.map((value: number) => Math.abs(value))(turned.toArray()),
    [...node.scale, node.rotation.order],
    [node.name, node.visible, node.matrixWorldNeedsUpdate, node.children.length],
    Option.fromNullOr(node.parent).pipe(
      Option.match({ onNone: () => "none", onSome: (parent) => parent.name }),
    ),
  ];
};

const upstreamTree = (): UpstreamTree => {
  const events: string[] = [];
  const nodes = [
    new Object3D(),
    new Group(),
    new Mesh(new BoxGeometry(), new MeshBasicMaterial()),
    new PerspectiveCamera(),
    new LOD(),
  ];
  for (const [index, name] of ["first", "second", "third", "fourth", "fifth"].entries()) {
    const node = nodes[index] ?? new Object3D();
    node.name = name;
    for (const type of EVENT_TYPES) {
      Object3D.prototype.addEventListener.call(node, type, (event: object) => {
        let child = "none";
        if (Predicate.hasProperty(event, "child") && event.child instanceof Object3D) {
          child = event.child.name;
        }
        events.push(`${type} ${node.name} ${child}`);
      });
    }
  }
  return {
    node: (index) => nodes[index] ?? new Object3D(),
    read: () => [EffArray.map(upstreamState)(nodes), events],
  };
};

const isInsideOf = (candidate: OwnNode, holder: Object3DChildRef): boolean => {
  const seen = new Set<Object3DChildRef>();
  candidate.traverse((entry) => {
    seen.add(entry);
  });
  return seen.has(holder);
};

/** @hime5 effect-three.test.object-parity.upward */
const UPWARD = vec3(NOTHING, WHOLE, NOTHING);

/** @hime5 effect-three.test.object-parity.upstream-upward */
const UPSTREAM_UPWARD = new Vector3(NOTHING, WHOLE, NOTHING);

/** @hime5 effect-three.test.object-parity.operations */
const OPERATIONS: Readonly<Record<string, (pair: TreePair, operation: Operation) => void>> = {
  place: ({ own, upstream }, { target, x, y, depth }) => {
    own.node(target).position.set(x, y, depth);
    upstream.node(target).position.set(x, y, depth);
  },
  turn: ({ own, upstream }, { target, x, y, depth, order }) => {
    own.node(target).rotation.set(x, y, { zz: depth, order });
    upstream.node(target).rotation.set(x, y, depth, order);
  },
  turnAxis: ({ own, upstream }, { target, x }) => {
    own.node(target).rotation.x = x;
    upstream.node(target).rotation.x = x;
  },
  reorder: ({ own, upstream }, { target, order }) => {
    own.node(target).rotation.order = order;
    upstream.node(target).rotation.order = order;
  },
  spin: ({ own, upstream }, { target, x, y, depth }) => {
    own
      .node(target)
      .quaternion.setFromAxisAngle(UPWARD, x)
      .multiply(quatFromEuler({ x: y + LEAN.x, y: depth, zz: LEAN.zz, order: "XYZ" }));
    upstream
      .node(target)
      .quaternion.setFromAxisAngle(UPSTREAM_UPWARD, x)
      .multiply(new Quaternion().setFromEuler(new Euler(y + LEAN.x, depth, LEAN.zz, "XYZ")));
  },
  resize: ({ own, upstream }, { target, size }) => {
    own.node(target).scale.setScalar(size);
    upstream.node(target).scale.setScalar(size);
  },
  pivot: ({ own, upstream }, { target, x, y, depth }) => {
    own.node(target).pivot = Option.some(vec3(x, y, depth));
    upstream.node(target).pivot = new Vector3(x, y, depth);
  },
  rotateEach: ({ own, upstream }, { target, x, y, depth }) => {
    own.node(target).rotateX(x).rotateY(y).rotateZ(depth);
    upstream.node(target).rotateX(x).rotateY(y).rotateZ(depth);
  },
  rotateWorld: ({ own, upstream }, { target, x }) => {
    own.node(target).rotateOnWorldAxis(UPWARD, x);
    upstream.node(target).rotateOnWorldAxis(UPSTREAM_UPWARD, x);
  },
  translateEach: ({ own, upstream }, { target, x, y, depth }) => {
    own.node(target).translateX(x).translateY(y).translateZ(depth);
    upstream.node(target).translateX(x).translateY(y).translateZ(depth);
  },
  look: ({ own, upstream }, { target, x, y, depth }) => {
    own.node(target).lookAt(vec3(x, y, depth));
    upstream.node(target).lookAt(x, y, depth);
  },
  add: ({ own, upstream }, { target, other }) => {
    if (!isInsideOf(own.node(other), own.node(target))) {
      own.node(target).add(own.node(other));
      upstream.node(target).add(upstream.node(other));
    }
  },
  attach: ({ own, upstream }, { target, other }) => {
    if (!isInsideOf(own.node(other), own.node(target))) {
      own.node(target).attach(own.node(other));
      upstream.node(target).attach(upstream.node(other));
    }
  },
  remove: ({ own, upstream }, { target, other }) => {
    own.node(target).remove(own.node(other));
    upstream.node(target).remove(upstream.node(other));
  },
  leave: ({ own, upstream }, { target }) => {
    own.node(target).removeFromParent();
    upstream.node(target).removeFromParent();
  },
  clear: ({ own, upstream }, { target }) => {
    own.node(target).clear();
    upstream.node(target).clear();
  },
  apply: ({ own, upstream }, { target, other }) => {
    own.node(target).applyMatrix4(own.node(other).matrix);
    upstream.node(target).applyMatrix4(upstream.node(other).matrix);
  },
  updateDown: ({ own, upstream }, { target, flag }) => {
    own.node(target).updateMatrixWorld(flag);
    upstream.node(target).updateMatrixWorld(flag);
  },
  updateUp: ({ own, upstream }, { target, flag }) => {
    own.node(target).updateWorldMatrix(true, flag);
    upstream.node(target).updateWorldMatrix(true, flag);
  },
  hold: ({ own, upstream }, { target, flag }) => {
    own.node(target).matrixAutoUpdate = flag;
    upstream.node(target).matrixAutoUpdate = flag;
  },
  holdWorld: ({ own, upstream }, { target, flag }) => {
    own.node(target).matrixWorldAutoUpdate = flag;
    upstream.node(target).matrixWorldAutoUpdate = flag;
  },
  copy: ({ own, upstream }, { other }) => {
    own.node(NOTHING).copy(own.node(other), false);
    upstream.node(NOTHING).copy(upstream.node(other), false);
  },
  clone: ({ own, upstream }, { target, other }) => {
    own.node(target).add(own.node(other).clone());
    upstream.node(target).add(upstream.node(other).clone());
  },
  dispose: ({ own, upstream }, { target }) => {
    own.node(target).dispose();
    upstream.node(target).dispose();
  },
};

const leavesOf = (value: unknown): readonly unknown[] => {
  if (EffArray.isArray(value)) {
    return EffArray.flatMap(leavesOf)(value);
  }
  return [value];
};

const isSame = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    const room = OBJECT_PLAN.tolerance * Math.max(Math.abs(upstream), FIRST_SEED);
    return Object.is(own, upstream) || Math.abs(own - upstream) <= room;
  }
  return own === upstream;
};

const isSameState = ({ own, upstream }: TreePair): boolean => {
  const mine = leavesOf(own.read());
  const theirs = leavesOf(upstream.read());
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every((value, index) => isSame(mine[index], value)),
    )
  );
};

/** @hime5 effect-three.test.object-parity.operation-history */
const operation = record({
  kind: constantFrom(
    "add",
    "attach",
    "turn",
    "place",
    "place",
    "turn",
    "turnAxis",
    "reorder",
    "spin",
    "resize",
    "pivot",
    "rotateEach",
    "rotateWorld",
    "translateEach",
    "look",
    "add",
    "attach",
    "remove",
    "leave",
    "clear",
    "apply",
    "updateDown",
    "updateUp",
    "hold",
    "holdWorld",
    "copy",
    "clone",
    "dispose",
  ),
  target: nodeSlot,
  other: nodeSlot,
  x: reach,
  y: reach,
  depth: reach,
  size: double({ min: OBJECT_PLAN.smallest, max: OBJECT_PLAN.largest, noNaN: true }),
  flag: boolean(),
  order: constantFrom("XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"),
});

oracleProperty({
  id: "effect-three.scene.object-moves-like-three",
  owns: ["src/scene/mutable-object.ts#MutableObject3DBase", "src/scene/object-pose.ts#ObjectPose"],
  law: {
    statement:
      "Placing, turning, reparenting, copying and updating nodes keeps every matrix, angle, parent and event as in three.",
    authority: "three@0.188.0 Object3D",
    limits:
      "Five nodes, uniform scales and up to twenty-four operations; a quaternion and its negative count as the same turn; single precision matrices allow a relative gap of 0.002.",
  },
  histories: {
    arbitrary: array(operation, { minLength: 4, maxLength: OBJECT_PLAN.operations }),
    runs: OBJECT_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (operations, observe) => {
    const pair = { own: ownTree(), upstream: upstreamTree() };
    for (const [index, step] of operations.entries()) {
      const apply = Option.fromUndefinedOr(OPERATIONS[step.kind]);
      if (Option.isSome(apply)) {
        apply.value(pair, step);
      }
      observe(`${index} ${step.kind}`, isSameState(pair));
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three object state", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
