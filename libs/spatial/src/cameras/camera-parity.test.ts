import { createMat4 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, pipe } from "effect";
import { boolean, double, integer, record } from "fast-check";
import {
  OrthographicCamera,
  PerspectiveCamera,
  StereoCamera,
  Vector2,
  Vector3,
  WebGPUCoordinateSystem,
} from "three";

import {
  createCamera,
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
  createStereoCamera,
} from "./index.ts";

/** @hime5 effect-three.test.camera-parity.plan */
const CAMERA_PLAN = { tolerance: 1e-3, runs: 300, half: 2, near: 0.5, far: 90 } as const;

/** @hime5 effect-three.test.camera-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.camera-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.camera-parity.lens */
interface Lens {
  readonly fov: number;
  readonly aspect: number;
  readonly zoom: number;
  readonly focus: number;
  readonly filmOffset: number;
  readonly focal: number;
  readonly useFocal: boolean;
  readonly size: number;
  readonly turn: number;
  readonly place: number;
  readonly eyeSep: number;
  readonly distance: number;
}

type OwnLens = ReturnType<typeof createPerspectiveCameraHandle>;

const ownCamera = (lens: Lens): OwnLens => {
  const camera = createPerspectiveCameraHandle({
    ...lens,
    near: CAMERA_PLAN.near,
    far: CAMERA_PLAN.far,
  });
  if (lens.useFocal) {
    camera.setFocalLength(lens.focal);
  }
  camera.position.set(lens.place, lens.turn, lens.place);
  camera.rotation.y = lens.turn;
  camera.scale.setScalar(lens.size);
  camera.updateProjectionMatrix().updateMatrixWorld();
  return camera;
};

const refreshUpstream = (camera: PerspectiveCamera): PerspectiveCamera => {
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
};

const upstreamCamera = (lens: Lens): PerspectiveCamera => {
  const { fov, aspect, zoom, focus, filmOffset } = lens;
  const camera = new PerspectiveCamera(fov, aspect, CAMERA_PLAN.near, CAMERA_PLAN.far);
  Object.assign(camera, { coordinateSystem: WebGPUCoordinateSystem, zoom, focus, filmOffset });
  if (lens.useFocal) {
    camera.setFocalLength(lens.focal);
  }
  camera.position.set(lens.place, lens.turn, lens.place);
  camera.rotation.y = lens.turn;
  camera.scale.setScalar(lens.size);
  return refreshUpstream(camera);
};

const stereoNumbers = (lens: Lens): readonly number[] => {
  const stereo = createStereoCamera();
  stereo.eyeSep = lens.eyeSep;
  stereo.update(ownCamera(lens));
  const { cameraL, cameraR } = stereo;
  cameraL.updateMatrixWorld();
  cameraR.updateMatrixWorld();
  return [
    ...cameraL.projectionMatrix.elements,
    ...cameraR.projectionMatrix.elements,
    ...cameraL.matrixWorldInverse.elements,
    ...cameraR.matrixWorldInverse.elements,
    cameraL.layers.mask,
    cameraR.layers.mask,
  ];
};

const upstreamStereoNumbers = (lens: Lens): readonly number[] => {
  const stereo = new StereoCamera();
  stereo.eyeSep = lens.eyeSep;
  stereo.update(upstreamCamera(lens));
  const { cameraL, cameraR } = stereo;
  cameraL.updateMatrixWorld();
  cameraR.updateMatrixWorld();
  return [
    ...cameraL.projectionMatrix.elements,
    ...cameraR.projectionMatrix.elements,
    ...cameraL.matrixWorldInverse.elements,
    ...cameraR.matrixWorldInverse.elements,
    cameraL.layers.mask,
    cameraR.layers.mask,
  ];
};

const lensNumbers = (lens: Lens): readonly number[] => {
  const camera = ownCamera(lens);
  const copied = camera.clone();
  const direction = camera.getWorldDirection();
  const { min, max } = camera.getViewBounds(lens.distance);
  const size = camera.getViewSize(lens.distance);
  return [
    ...copied.projectionMatrix.elements,
    ...copied.matrixWorldInverse.elements,
    ...createCamera().copy(camera).matrixWorld.elements,
    direction.x,
    direction.y,
    direction.zz,
    copied.fov,
    copied.getFocalLength(),
    copied.getEffectiveFov(),
    copied.getFilmWidth(),
    copied.getFilmHeight(),
    min.x,
    min.y,
    max.x,
    max.y,
    size.x,
    size.y,
  ];
};

const upstreamLensNumbers = (lens: Lens): readonly number[] => {
  const camera = upstreamCamera(lens);
  const copied = camera.clone();
  const min = new Vector2();
  const max = new Vector2();
  camera.getViewBounds(lens.distance, min, max);
  return [
    ...copied.projectionMatrix.elements,
    ...copied.matrixWorldInverse.elements,
    ...camera.matrixWorld.elements,
    ...camera.getWorldDirection(new Vector3()),
    copied.fov,
    copied.getFocalLength(),
    copied.getEffectiveFOV(),
    copied.getFilmWidth(),
    copied.getFilmHeight(),
    ...min,
    ...max,
    ...camera.getViewSize(lens.distance, new Vector2()),
  ];
};

const flatNumbers = (lens: Lens): readonly number[] => {
  const camera = createOrthographicCameraHandle({
    left: -lens.aspect,
    right: lens.focus,
    top: lens.zoom,
    bottom: -lens.size,
    zoom: lens.zoom,
    near: CAMERA_PLAN.near,
    far: CAMERA_PLAN.far,
  }).clone();
  return [...camera.projectionMatrix.elements, camera.left, camera.right, camera.top];
};

const upstreamFlatNumbers = (lens: Lens): readonly number[] => {
  const camera = new OrthographicCamera(
    -lens.aspect,
    lens.focus,
    lens.zoom,
    -lens.size,
    CAMERA_PLAN.near,
    CAMERA_PLAN.far,
  );
  camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.zoom = lens.zoom;
  camera.updateProjectionMatrix();
  const copied = camera.clone();
  return [...copied.projectionMatrix.elements, copied.left, copied.right, copied.top];
};

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every(
      (value, index) =>
        Math.abs((own[index] ?? Number.NaN) - value) <=
        CAMERA_PLAN.tolerance * Math.max(Math.abs(value), FIRST_SEED),
    ),
  );

/** @hime5 effect-three.test.camera-parity.size-history */
const sizeHistory = integer({ min: 1, max: 4 }).map((step) => step / CAMERA_PLAN.half);

oracleProperty({
  id: "effect-three.cameras.lens-like-three",
  owns: [
    "src/cameras/mutable-perspective-camera.ts#MutablePerspectiveCameraImpl",
    "src/cameras/mutable-ortho-camera.ts#createOrthographicCameraHandle",
    "src/cameras/mutable-camera-base.ts#MutableCameraBase",
    "src/cameras/stereo-camera.ts#createStereoCamera",
  ],
  law: {
    statement: "A camera and its stereo pair have the matrices, lens and view size of three.",
    authority: "three@0.188.0 PerspectiveCamera, OrthographicCamera and StereoCamera",
    limits: "Uniform scales and a relative gap of 0.001 for single precision matrices.",
  },
  histories: {
    arbitrary: record({
      fov: integer({ min: 20, max: 120 }),
      aspect: double({ min: 0.4, max: 2.5, noNaN: true }),
      zoom: double({ min: 0.5, max: 3, noNaN: true }),
      focus: double({ min: 1, max: 20, noNaN: true }),
      filmOffset: double({ min: -10, max: 10, noNaN: true }),
      focal: double({ min: 15, max: 90, noNaN: true }),
      useFocal: boolean(),
      size: sizeHistory,
      turn: double({ min: -3, max: 3, noNaN: true }),
      place: double({ min: -5, max: 5, noNaN: true }),
      eyeSep: double({ min: 0, max: 0.5, noNaN: true }),
      distance: double({ min: 1, max: 20, noNaN: true }),
    }),
    runs: CAMERA_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (lens, observe) => {
    observe("perspective", isClose(lensNumbers(lens), upstreamLensNumbers(lens)));
    observe("stereo", isClose(stereoNumbers(lens), upstreamStereoNumbers(lens)));
    observe("orthographic", isClose(flatNumbers(lens), upstreamFlatNumbers(lens)));
    observe("identity", createMat4().equals(createCamera().matrixWorldInverse));
  },
  check: (_lens, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "three camera numbers", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
