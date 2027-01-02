import { createVec3, vec3 } from "@effect-three/math/math";
import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import type { createCamera } from "@effect-three/spatial/cameras";
import { Array as EffArray, Predicate, Record as EffRecord, pipe } from "effect";

import { HelperLines } from "./helper-lines.ts";
import {
  colorRows,
  helperGeometry,
  paintGeometry,
  plainLine,
  pointRows,
  tintOf,
  writeRows,
} from "./parts.ts";
import type { HelperColor, LineHandle, Point } from "./parts.ts";

/** @hime5 effect-three.helpers.camera.watched */
type WatchedCamera = Readonly<
  Pick<
    ReturnType<typeof createCamera>,
    "depthMode" | "matrixWorld" | "projectionMatrixInverse" | "reversedDepth"
  >
> &
  Readonly<{ updateProjectionMatrix?: () => unknown }>;

/** @hime5 effect-three.helpers.camera.marks */
const MARKS = {
  eye: { x: 0, y: 0, place: "eye" },
  middle: { x: 0, y: 0, place: "near" },
  end: { x: 0, y: 0, place: "far" },
  n1: { x: -1, y: -1, place: "near" },
  n2: { x: 1, y: -1, place: "near" },
  n3: { x: -1, y: 1, place: "near" },
  n4: { x: 1, y: 1, place: "near" },
  f1: { x: -1, y: -1, place: "far" },
  f2: { x: 1, y: -1, place: "far" },
  f3: { x: -1, y: 1, place: "far" },
  f4: { x: 1, y: 1, place: "far" },
  u1: { x: 0.7, y: 1.1, place: "near" },
  u2: { x: -0.7, y: 1.1, place: "near" },
  u3: { x: 0, y: 2, place: "near" },
  cf1: { x: -1, y: 0, place: "far" },
  cf2: { x: 1, y: 0, place: "far" },
  cf3: { x: 0, y: -1, place: "far" },
  cf4: { x: 0, y: 1, place: "far" },
  cn1: { x: -1, y: 0, place: "near" },
  cn2: { x: 1, y: 0, place: "near" },
  cn3: { x: 0, y: -1, place: "near" },
  cn4: { x: 0, y: 1, place: "near" },
} as const;

type MarkName = keyof typeof MARKS;

/** @hime5 effect-three.helpers.camera.colors */
const COLORS = {
  frustum: "#ffaa00",
  cone: "#ff0000",
  up: "#00aaff",
  target: "#ffffff",
  cross: "#333333",
} as const;

/** @hime5 effect-three.helpers.camera.paths */
const PATHS: Readonly<Record<keyof typeof COLORS, readonly MarkName[]>> = {
  frustum: [
    "n1",
    "n2",
    "n2",
    "n4",
    "n4",
    "n3",
    "n3",
    "n1",
    "f1",
    "f2",
    "f2",
    "f4",
    "f4",
    "f3",
    "f3",
    "f1",
    "n1",
    "f1",
    "n2",
    "f2",
    "n3",
    "f3",
    "n4",
    "f4",
  ],
  cone: ["eye", "n1", "eye", "n2", "eye", "n3", "eye", "n4"],
  up: ["u1", "u2", "u2", "u3", "u3", "u1"],
  target: ["middle", "end"],
  cross: ["eye", "middle", "cn1", "cn2", "cn3", "cn4", "cf1", "cf2", "cf3", "cf4"],
};

/** @hime5 effect-three.helpers.camera.path-order */
const PATH_ORDER = ["frustum", "cone", "up", "target", "cross"] as const;

/** @hime5 effect-three.helpers.camera.ends */
const ENDS = EffArray.flatMap((path: keyof typeof COLORS) => PATHS[path])(PATH_ORDER);

type PartColors = Readonly<Record<keyof typeof COLORS, HelperColor>>;

const nearDepth = ({ reversedDepth, depthMode }: WatchedCamera): number => {
  if (reversedDepth) {
    return WHOLE;
  }
  if (depthMode === "webgl-neg-one-to-one") {
    return FLIPPED;
  }
  return NOTHING;
};

const markPlace = (camera: WatchedCamera, name: MarkName): Point => {
  const { x: px, y: py, place } = MARKS[name];
  if (place === "eye") {
    return vec3();
  }
  let depth = nearDepth(camera);
  if (place === "far") {
    depth = Number(!camera.reversedDepth);
  }
  return createVec3(px, py, depth).applyMatrix4(camera.projectionMatrixInverse);
};

const refreshProjection = (camera: WatchedCamera): void => {
  if (Predicate.isNotUndefined(camera.updateProjectionMatrix)) {
    camera.updateProjectionMatrix();
  }
};

/** @hime5 effect-three.helpers.camera.handle */
interface CameraHelper extends LineHandle {
  readonly camera: WatchedCamera;
  readonly setColors: (colors: Partial<PartColors>) => CameraHelper;
  readonly update: () => void;
}

class CameraHelperImpl extends HelperLines implements CameraHelper {
  public readonly camera: WatchedCamera;

  public constructor(camera: WatchedCamera, colors: Partial<PartColors>) {
    refreshProjection(camera);
    const geometry = helperGeometry(EffArray.map(() => vec3())(ENDS));
    paintGeometry(geometry, EffArray.map(() => tintOf(COLORS.target))(ENDS));
    super("line-segments", geometry, plainLine({ vertexColors: true }));
    this.camera = camera;
    this.matrix = camera.matrixWorld;
    this.matrixAutoUpdate = false;
    this.update();
    this.setColors(colors);
  }

  public setColors(colors: Partial<PartColors>): this {
    const chosen = { ...COLORS, ...colors };
    const ends = EffArray.flatMap((path: keyof typeof COLORS) => {
      const tint = tintOf(chosen[path]);
      return EffArray.map(() => tint)(PATHS[path]);
    })(PATH_ORDER);
    writeRows(this.geometry, "color", colorRows(ends));
    return this;
  }

  public update(): void {
    const places = pipe(
      MARKS,
      EffRecord.map((_mark, name) => markPlace(this.camera, name)),
    );
    const ends = EffArray.map((name: MarkName) => places[name])(ENDS);
    writeRows(this.geometry, "position", pointRows(ends));
  }
}

export const createCameraHelper = (
  camera: WatchedCamera,
  colors: Partial<PartColors> = {},
): CameraHelper => new CameraHelperImpl(camera, colors);
