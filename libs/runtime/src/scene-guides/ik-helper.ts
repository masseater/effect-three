import { createMat4, createVec3, vec3 } from "@effect-three/math/math";
import { basicMaterial, lineBasicMaterial } from "@effect-three/shading/materials";
import { sphereGeometry } from "@effect-three/spatial/geometry";
import { createLine, createMesh, objectClass } from "@effect-three/spatial/scene";
import { Array as EffArray } from "effect";

import type { createIkSolver } from "#/animation/index.ts";

import { helperGeometry, pointRows, tintOf, writeRows } from "./parts.ts";
import type { HelperColor, LineHandle, NodeHandle } from "./parts.ts";

type WatchedSolver = ReturnType<typeof createIkSolver>;

type WatchedBone = WatchedSolver["bones"][number];

type BallHandle = ReturnType<typeof createMesh>;

/** @hime5 effect-three.helpers.ik.figure */
interface ChainFigure {
  readonly joints: readonly WatchedBone[];
  readonly balls: readonly BallHandle[];
  readonly line: LineHandle;
}

/** @hime5 effect-three.helpers.ik.handle */
interface IkHelper extends NodeHandle {
  readonly root: NodeHandle;
  readonly solver: WatchedSolver;
}

/** @hime5 effect-three.helpers.ik.look */
const LOOK = {
  target: "#ff8888",
  effector: "#88ff88",
  link: "#8888ff",
  line: "#ff0000",
  ballSize: 0.25,
  columns: 16,
  rows: 8,
} as const;

/** @hime5 effect-three.helpers.ik.overlay */
const OVERLAY = { depthTest: false, depthWrite: false, transparent: true } as const;

const ballOf = (color: HelperColor, radius: number): BallHandle =>
  createMesh(
    sphereGeometry({ heightSegments: LOOK.rows, radius, widthSegments: LOOK.columns }),
    basicMaterial({ ...OVERLAY, color: tintOf(color) }),
  );

const figureOf = (
  { effector, links, target }: WatchedSolver["chains"][number],
  bones: readonly WatchedBone[],
  radius: number,
): ChainFigure => {
  const order = [
    target,
    effector,
    ...EffArray.map(({ index }: (typeof links)[number]) => index)(links),
  ];
  const joints = EffArray.getSomes(
    EffArray.map((index: number) => EffArray.get(bones, index))(order),
  );
  const line = createLine(
    helperGeometry(EffArray.map(() => vec3())(joints)),
    lineBasicMaterial({ ...OVERLAY, color: tintOf(LOOK.line) }),
  );
  const colors = [LOOK.target, LOOK.effector, ...EffArray.map(() => LOOK.link)(links)];
  const balls = EffArray.map((color: HelperColor) => ballOf(color, radius))(colors);
  return { balls, joints, line };
};

const followJoints = ({ balls, joints, line }: ChainFigure, root: NodeHandle): void => {
  const intoRoot = createMat4().copy(root.matrixWorld).invert();
  const points = EffArray.map(({ matrixWorld }: WatchedBone) =>
    createVec3().setFromMatrixPosition(matrixWorld).applyMatrix4(intoRoot).toImmutable(),
  )(joints);
  for (const [ball, point] of EffArray.zip(balls, points)) {
    ball.position.copy(point);
  }
  writeRows(line.geometry, "position", pointRows(points));
};

class IkHelperImpl extends objectClass() implements IkHelper {
  public readonly root: NodeHandle;
  public readonly solver: WatchedSolver;
  readonly #figures: readonly ChainFigure[];

  public constructor(root: NodeHandle, solver: WatchedSolver, radius: number) {
    super("object", { matrixAutoUpdate: false });
    this.root = root;
    this.solver = solver;
    this.matrix.copy(root.matrixWorld);
    this.#figures = EffArray.map((chain: WatchedSolver["chains"][number]) =>
      figureOf(chain, solver.bones, radius),
    )(solver.chains);
    for (const { balls, line } of this.#figures) {
      this.add(...balls, line);
    }
  }

  public override updateMatrixWorld(force = false): void {
    if (this.visible) {
      for (const figure of this.#figures) {
        followJoints(figure, this.root);
      }
    }
    this.matrix.copy(this.root.matrixWorld);
    super.updateMatrixWorld(force);
  }

  public override dispose(): void {
    super.dispose();
    for (const { balls, line } of this.#figures) {
      for (const { geometry } of [...balls, line]) {
        geometry.dispose();
      }
    }
  }
}

export const createIkHelper = (
  root: NodeHandle,
  solver: WatchedSolver,
  sphereSize: number = LOOK.ballSize,
): IkHelper => new IkHelperImpl(root, solver, sphereSize);
