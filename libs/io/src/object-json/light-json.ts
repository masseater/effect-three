import { createColor } from "@effect-three/math/math";
import { BYTE_MOD, TWICE } from "@effect-three/numbers";
import {
  createAmbientLight,
  createDirectionalLight,
  createHemisphereLight,
  createLightProbe,
  createPointLight,
  createRectAreaLight,
  createSpotLight,
} from "@effect-three/shading/lights";
import {
  createOrthographicCameraHandle,
  createPerspectiveCameraHandle,
} from "@effect-three/spatial/cameras";
import { Record as EffRecord, Schema, Struct } from "effect";

import { HexColor } from "#/scene-json/index.ts";

import {
  cameraFields,
  cameraType,
  readOrthographicCamera,
  readPerspectiveCamera,
} from "./camera-json.ts";
import type { LensCamera } from "./camera-json.ts";
import { readerOf } from "./json-reader.ts";
import type { JsonReader } from "./json-reader.ts";
import { nodeFields } from "./object-fields.ts";

export type Light = ReturnType<typeof createAmbientLight>;

/** @hime5 effect-three.io.object-json.light.amount */
const Amount = Schema.optionalKey(Schema.Finite);

/** @hime5 effect-three.io.object-json.light.box */
const BoundsSchema = Schema.Struct({
  minX: Amount,
  maxX: Amount,
  maxY: Amount,
  minY: Amount,
  nearPlane: Amount,
  farPlane: Amount,
}).pipe(
  Schema.encodeKeys({
    minX: "left",
    maxX: "right",
    maxY: "top",
    minY: "bottom",
    nearPlane: "near",
    farPlane: "far",
  }),
);

/** @hime5 effect-three.io.object-json.light.shadow */
const ShadowSchema = Schema.Struct({
  intensity: Amount,
  bias: Amount,
  normalBias: Amount,
  radius: Amount,
  blurSamples: Amount,
  autoUpdate: Schema.optionalKey(Schema.Boolean),
  mapType: Amount,
  focus: Amount,
  aspect: Amount,
  mapSize: Schema.Tuple([Schema.Finite, Schema.Finite]).pipe(Schema.optionalKey),
  camera: Schema.optionalKey(BoundsSchema),
});

/** @hime5 effect-three.io.object-json.light.schema */
const LightSchema = Schema.Struct({
  color: Schema.optionalKey(HexColor),
  groundColor: Schema.optionalKey(HexColor),
  intensity: Amount,
  distance: Amount,
  decay: Amount,
  angle: Amount,
  penumbra: Amount,
  width: Amount,
  height: Amount,
  shCoefficients: Schema.Array(Schema.Finite).pipe(Schema.optionalKey),
  shadow: Schema.optionalKey(ShadowSchema),
}).pipe(Schema.encodeKeys({ shCoefficients: "sh" }));

/** @hime5 effect-three.io.object-json.light.fields */
type LightFields = Partial<typeof LightSchema.Encoded> & Readonly<{ target?: string }>;

/** @hime5 effect-three.io.object-json.light.known-light */
interface KnownLight {
  readonly type: string;
  readonly make: typeof createAmbientLight;
  readonly write: (light: Light) => LightFields;
}

/** @hime5 effect-three.io.object-json.light.shadow-lens */
const SHADOW_LENS = { spot: 50, point: 90, near: 0.5, far: 500 } as const;

/** @hime5 effect-three.io.object-json.light.default-map */
const DEFAULT_MAP = [BYTE_MOD * TWICE, BYTE_MOD * TWICE] as const;

/** @hime5 effect-three.io.object-json.light.picture-type */
const MAP_TYPE = 1009;

const shadowBox = ({ shadow }: Light): LensCamera => {
  const { minX, maxX, minY, maxY, nearPlane, farPlane } = shadow.frustum;
  return createOrthographicCameraHandle({
    left: minX,
    right: maxX,
    top: maxY,
    bottom: minY,
    near: nearPlane,
    far: farPlane,
  });
};

const shadowCamera = (light: Light): LensCamera => {
  const { near, far } = SHADOW_LENS;
  if (light.lightKind === "directional") {
    return shadowBox(light);
  }
  if (light.lightKind === "spot") {
    return createPerspectiveCameraHandle({ fov: SHADOW_LENS.spot, aspect: 1, near, far });
  }
  return createPerspectiveCameraHandle({ fov: SHADOW_LENS.point, aspect: 1, near, far });
};

const shadowJson = (light: Light): NonNullable<LightFields["shadow"]> => {
  const { shadow } = light;
  const camera = shadowCamera(light);
  camera.uuid = `${light.uuid}:shadow-camera`;
  const { matrix: _matrix, ...fields } = nodeFields(camera, cameraType(camera));
  return {
    ...Struct.pick(shadow, ["intensity", "bias", "normalBias", "radius"]),
    autoUpdate: true,
    blurSamples: shadow.blurSamples,
    mapSize: [shadow.mapSize.width, shadow.mapSize.height],
    mapType: MAP_TYPE,
    camera: { ...fields, ...cameraFields(camera) },
  };
};

const noExtras = (): LightFields => ({});

/** @hime5 effect-three.io.object-json.light.known-lights */
const KNOWN_LIGHTS: Readonly<Record<Light["lightKind"], KnownLight>> = {
  ambient: { type: "AmbientLight", make: createAmbientLight, write: noExtras },
  hemisphere: {
    type: "HemisphereLight",
    make: createHemisphereLight,
    write: ({ groundColor }) => ({ groundColor: groundColor.getHex() }),
  },
  directional: {
    type: "DirectionalLight",
    make: createDirectionalLight,
    write: (light) => ({ shadow: shadowJson(light), target: light.target.uuid }),
  },
  point: {
    type: "PointLight",
    make: createPointLight,
    write: (light) => ({
      ...Struct.pick(light, ["distance", "decay"]),
      shadow: shadowJson(light),
    }),
  },
  spot: {
    type: "SpotLight",
    make: createSpotLight,
    write: (light) => ({
      ...Struct.pick(light, ["distance", "angle", "decay", "penumbra"]),
      target: light.target.uuid,
      shadow: { ...shadowJson(light), ...Struct.pick(light.shadow, ["focus", "aspect"]) },
    }),
  },
  "rect-area": {
    type: "RectAreaLight",
    make: createRectAreaLight,
    write: (light) => Struct.pick(light, ["width", "height"]),
  },
  probe: {
    type: "LightProbe",
    make: createLightProbe,
    write: ({ shCoefficients }) => ({ sh: shCoefficients }),
  },
};

export const lightType = ({ lightKind }: Light): string => KNOWN_LIGHTS[lightKind].type;

export const lightFields = (light: Light): LightFields => ({
  color: light.color.getHex(),
  intensity: light.intensity,
  ...KNOWN_LIGHTS[light.lightKind].write(light),
});

type ShadowOptions = NonNullable<Parameters<typeof createAmbientLight>[0]>["shadow"];

const shadowOptions = ({
  mapSize: [width, height] = DEFAULT_MAP,
  camera = {},
  autoUpdate: _autoUpdate,
  mapType: _mapType,
  ...softness
}: typeof ShadowSchema.Type): NonNullable<ShadowOptions> => ({
  ...softness,
  mapSize: { width, height },
  frustum: camera,
});

const readLight = readerOf("light json");

const lightReader = ({ make }: KnownLight): JsonReader<Light> =>
  readLight(LightSchema, ({ shadow = {}, color, groundColor, ...light }) =>
    make({
      ...light,
      color: createColor(color),
      groundColor: createColor(groundColor),
      shadow: shadowOptions(shadow),
    }),
  );

const lightReaders = (): Readonly<Record<string, JsonReader<Light>>> =>
  EffRecord.fromIterableWith(EffRecord.values(KNOWN_LIGHTS), (known) => [
    known.type,
    lightReader(known),
  ]);

/** @hime5 effect-three.io.object-json.light.stage-readers */
export const STAGE_READERS: Readonly<Record<string, JsonReader<LensCamera | Light>>> = {
  ...lightReaders(),
  PerspectiveCamera: readPerspectiveCamera,
  OrthographicCamera: readOrthographicCamera,
};
