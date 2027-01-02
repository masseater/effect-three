import {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
} from "@effect-three/spatial/cameras";
import { Option, Schema, Struct } from "effect";

import { readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";

type PerspectiveCamera = ReturnType<typeof createPerspectiveCameraHandle>;

type OrthographicCamera = ReturnType<typeof createOrthographicCameraHandle>;

/** @hime5 effect-three.io.object-json.camera.handle */
export type LensCamera = PerspectiveCamera | OrthographicCamera;

const readCamera = readerOf("camera json");

/** @hime5 effect-three.io.object-json.camera.amount */
const Amount = Schema.optionalKey(Schema.Finite);

/** @hime5 effect-three.io.object-json.camera.window */
const WindowSchema = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  fullWidth: Schema.Finite,
  fullHeight: Schema.Finite,
  offsetX: Schema.Finite,
  offsetY: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});

/** @hime5 effect-three.io.object-json.camera.shared */
const SHARED_LENS = {
  near: Amount,
  far: Amount,
  zoom: Amount,
  view: Schema.optionalKey(WindowSchema),
};

/** @hime5 effect-three.io.object-json.camera.perspective */
const PerspectiveSchema = Schema.Struct({
  ...SHARED_LENS,
  fov: Amount,
  aspect: Amount,
  focus: Amount,
  filmGauge: Amount,
  filmOffset: Amount,
});

/** @hime5 effect-three.io.object-json.camera.box */
const BoxSchema = Schema.Struct({
  ...SHARED_LENS,
  left: Schema.Finite,
  right: Schema.Finite,
  top: Schema.Finite,
  bottom: Schema.Finite,
});

/** @hime5 effect-three.io.object-json.camera.view-offset */
type ViewOffset = Option.Option.Value<LensCamera["view"]>;

const windowOf = (view: typeof WindowSchema.Type | undefined): Option.Option<ViewOffset> =>
  Option.fromUndefinedOr(view).pipe(
    Option.filter(({ enabled = true }) => enabled),
    Option.map(({ offsetX, offsetY, fullWidth, fullHeight, width, height }) => ({
      fullWidth,
      fullHeight,
      width,
      height,
      x: offsetX,
      y: offsetY,
    })),
  );

const placeWindow = <Lens extends LensCamera>(
  camera: Lens,
  view: Option.Option<ViewOffset>,
): Lens => {
  camera.view = view;
  camera.updateProjectionMatrix();
  return camera;
};

export const readPerspectiveCamera: JsonReader<LensCamera> = readCamera(
  PerspectiveSchema,
  ({ view, ...lens }) => placeWindow(createPerspectiveCameraHandle(lens), windowOf(view)),
);

export const readOrthographicCamera: JsonReader<LensCamera> = readCamera(
  BoxSchema,
  ({ view, ...lens }) => placeWindow(createOrthographicCameraHandle(lens), windowOf(view)),
);

const viewJson = (view: LensCamera["view"]): Readonly<{ view?: typeof WindowSchema.Type }> =>
  Option.match(view, {
    onNone: () => ({}),
    onSome: ({ x, y, ...size }) => ({ view: { enabled: true, ...size, offsetX: x, offsetY: y } }),
  });

export const cameraFields = (
  camera: LensCamera,
): typeof PerspectiveSchema.Encoded | typeof BoxSchema.Encoded => {
  if ("isPerspectiveCamera" in camera) {
    return {
      ...Struct.pick(camera, ["fov", "zoom", "near", "far", "focus", "aspect"]),
      ...viewJson(camera.view),
      ...Struct.pick(camera, ["filmGauge", "filmOffset"]),
    };
  }
  return {
    ...Struct.pick(camera, ["zoom", "left", "right", "top", "bottom", "near", "far"]),
    ...viewJson(camera.view),
  };
};

export const cameraType = (camera: LensCamera): string => {
  if ("isPerspectiveCamera" in camera) {
    return "PerspectiveCamera";
  }
  return "OrthographicCamera";
};
