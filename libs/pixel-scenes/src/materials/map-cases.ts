import type { vec2 } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import {
  basicMaterial,
  lambertMaterial,
  matcapMaterial,
  normalMaterial,
  phongMaterial,
  physicalMaterial,
  standardMaterial,
  toonMaterial,
} from "@effect-three/shading/materials";
import { createDataTextureHandle, dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray, Predicate, Record as EffRecord } from "effect";
import {
  BackSide,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  MeshMatcapNodeMaterial,
  MeshNormalNodeMaterial,
  MeshPhongNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  MeshToonNodeMaterial,
  NoColorSpace,
  ObjectSpaceNormalMap,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  TangentSpaceNormalMap,
  Vector2,
} from "three/webgpu";
import type { Material, MeshPhysicalNodeMaterialParameters } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

import { ALL_LIGHTS, SUN, ambient } from "./surface-cases.ts";

/** @hime5 effect-three.pixel-match.map-size */
const MAP_SIZE = 8;

/** @hime5 effect-three.pixel-match.map-waves */
const MAP_WAVES = {
  red: { across: 1, up: 0, shift: 0 },
  green: { across: 0, up: 1, shift: 1 },
  blue: { across: 1, up: 1, shift: 2 },
  alpha: { across: 2, up: 1, shift: 0.5 },
} as const;

/** @hime5 effect-three.pixel-match.map-level */
const MAP_LEVEL = { middle: 150, swing: 90 } as const;

const waveBytes = (index: number): readonly number[] => {
  const turn = (Math.PI + Math.PI) / MAP_SIZE;
  const column = index % MAP_SIZE;
  const row = Math.trunc(index / MAP_SIZE);
  return EffArray.map(({ across, up, shift }: (typeof MAP_WAVES)[keyof typeof MAP_WAVES]) => {
    const phase = (column * across + row * up) * turn + shift;
    return Math.round(MAP_LEVEL.middle + MAP_LEVEL.swing * Math.sin(phase));
  })(EffRecord.values(MAP_WAVES));
};

/** @hime5 effect-three.pixel-match.map-data */
export const MAP_DATA = new Uint8Array(EffArray.makeBy(MAP_SIZE * MAP_SIZE, waveBytes).flat());

type MapPoint = ReturnType<typeof vec2>;

export { dataTexture } from "@effect-three/shading/textures";

/** @hime5 effect-three.pixel-match.map-origin */
const ORIGIN: MapPoint = { x: 0, y: 0 };

/** @hime5 effect-three.pixel-match.map-unit */
const UNIT: MapPoint = { x: 1, y: 1 };

/** @hime5 effect-three.pixel-match.map-placement */
interface MapPlacement {
  readonly isSrgb?: boolean;
  readonly repeat?: MapPoint;
  readonly offset?: MapPoint;
  readonly rotation?: number;
  readonly hasMips?: boolean;
  readonly isMovable?: boolean;
}

const upstreamMap = ({
  isSrgb = false,
  repeat = UNIT,
  offset = ORIGIN,
  rotation = NOTHING,
  hasMips = false,
}: MapPlacement): DataTexture => {
  const texture = new DataTexture(MAP_DATA, MAP_SIZE, MAP_SIZE, RGBAFormat);
  texture.repeat.set(repeat.x, repeat.y);
  texture.offset.set(offset.x, offset.y);
  return Object.assign(texture, {
    rotation,
    magFilter: LinearFilter,
    minFilter: { true: LinearMipmapLinearFilter, false: LinearFilter }[`${hasMips}`],
    generateMipmaps: hasMips,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    colorSpace: { true: SRGBColorSpace, false: NoColorSpace }[`${isSrgb}`],
    needsUpdate: true,
  });
};

type PortTextureOptions = ReturnType<typeof dataTexture>;

const portColorSpace = (isSrgb: boolean): PortTextureOptions["colorSpace"] => {
  if (isSrgb) {
    return "srgb";
  }
  return "no-color-space";
};

const portMinFilter = (hasMips: boolean): PortTextureOptions["minFilter"] => {
  if (hasMips) {
    return "linear-mipmap-linear";
  }
  return "linear";
};

type PortMaterial = ReturnType<SurfaceCase["port"]>;

const portMapOptions = (
  id: string,
  { isSrgb = false, hasMips = false }: MapPlacement,
): NonNullable<Parameters<typeof dataTexture>[0]> => ({
  id: `map-${id}`,
  data: MAP_DATA,
  width: MAP_SIZE,
  height: MAP_SIZE,
  magFilter: "linear",
  minFilter: portMinFilter(hasMips),
  mipmaps: hasMips,
  wrapS: "repeat",
  wrapT: "repeat",
  colorSpace: portColorSpace(isSrgb),
});

const movableMap = (
  id: string,
  placement: MapPlacement,
): ReturnType<typeof createDataTextureHandle> => {
  const { repeat = UNIT, offset = ORIGIN, rotation = NOTHING } = placement;
  const handle = createDataTextureHandle(portMapOptions(id, placement));
  Object.assign(handle.repeat, repeat);
  Object.assign(handle.offset, offset);
  return Object.assign(handle, { rotation });
};

const portMap = (id: string, placement: MapPlacement): NonNullable<PortMaterial["map"]> => {
  if (placement.isMovable === true) {
    return movableMap(id, placement);
  }
  const { repeat = UNIT, offset = ORIGIN, rotation = NOTHING } = placement;
  return dataTexture({ ...portMapOptions(id, placement), repeat, offset, rotation });
};

/** @hime5 effect-three.pixel-match.map-materials */
const MATERIALS = {
  basic: { upstream: MeshBasicNodeMaterial, port: basicMaterial },
  lambert: { upstream: MeshLambertNodeMaterial, port: lambertMaterial },
  phong: { upstream: MeshPhongNodeMaterial, port: phongMaterial },
  toon: { upstream: MeshToonNodeMaterial, port: toonMaterial },
  matcap: { upstream: MeshMatcapNodeMaterial, port: matcapMaterial },
  normal: { upstream: MeshNormalNodeMaterial, port: normalMaterial },
  standard: { upstream: MeshStandardNodeMaterial, port: standardMaterial },
  physical: { upstream: MeshPhysicalNodeMaterial, port: physicalMaterial },
} as const;

/** @hime5 effect-three.pixel-match.map-sides */
const SIDES = { front: FrontSide, back: BackSide, double: DoubleSide } as const;

/** @hime5 effect-three.pixel-match.normal-spaces */
const NORMAL_SPACES = {
  "tangent-space": TangentSpaceNormalMap,
  "object-space": ObjectSpaceNormalMap,
} as const;

type SharedValues = Readonly<
  Pick<
    MeshPhysicalNodeMaterialParameters,
    | "roughness"
    | "metalness"
    | "clearcoat"
    | "clearcoatRoughness"
    | "sheen"
    | "sheenRoughness"
    | "iridescence"
    | "anisotropy"
    | "anisotropyRotation"
    | "diffuseRoughness"
    | "specularIntensity"
    | "transparent"
    | "alphaTest"
    | "flatShading"
    | "bumpScale"
    | "aoMapIntensity"
    | "lightMapIntensity"
    | "displacementScale"
    | "displacementBias"
    | "transmission"
    | "thickness"
    | "attenuationDistance"
    | "dispersion"
    | "ior"
    | "opacity"
    | "forceSinglePass"
    | "vertexColors"
    | "alphaHash"
  >
>;

/** @hime5 effect-three.pixel-match.map-spec */
interface MapSpec {
  readonly kind: keyof typeof MATERIALS;
  readonly maps: readonly (keyof PortMaterial)[];
  readonly values?: SharedValues;
  readonly placement?: MapPlacement;
  readonly side?: keyof typeof SIDES;
  readonly normalScale?: MapPoint;
  readonly space?: keyof typeof NORMAL_SPACES;
  readonly glow?: number;
  readonly hasFloor?: boolean;
}

/** @hime5 effect-three.pixel-match.map-lights */
const LIGHTS: Readonly<Record<MapSpec["kind"], SurfaceCase["lights"]>> = {
  basic: [],
  normal: [],
  matcap: [],
  toon: [SUN],
  phong: [SUN],
  lambert: [SUN, ambient(WHOLE)],
  standard: ALL_LIGHTS,
  physical: ALL_LIGHTS,
};

const fillMaps = <TMap>(maps: MapSpec["maps"], texture: TMap): Readonly<Record<string, TMap>> =>
  EffRecord.fromIterableWith(maps, (name) => [name, texture]);

const toUpstream = ({ x, y }: MapPoint): Vector2 => new Vector2(x, y);

/** @hime5 effect-three.pixel-match.map-fade */
const FADE = { red: 0.9, green: 0.5, blue: 0.3 } as const;

const upstreamLayer = (spec: MapSpec): Readonly<MeshPhysicalNodeMaterialParameters> => {
  if (spec.kind !== "physical") {
    return {};
  }
  return {
    clearcoatNormalScale: toUpstream(spec.normalScale ?? UNIT),
    sheenColor: new Color(WHOLE, WHOLE, WHOLE),
    attenuationColor: new Color(FADE.red, FADE.green, FADE.blue),
  };
};

const upstreamGlow = ({ glow }: MapSpec): Readonly<MeshPhysicalNodeMaterialParameters> => {
  if (Predicate.isUndefined(glow)) {
    return {};
  }
  return { emissive: new Color(glow, glow, glow) };
};

const upstreamBend = ({
  normalScale,
  space,
}: MapSpec): Readonly<MeshPhysicalNodeMaterialParameters> => {
  if (Predicate.isUndefined(normalScale)) {
    return {};
  }
  return {
    normalScale: toUpstream(normalScale),
    normalMapType: NORMAL_SPACES[space ?? "tangent-space"],
  };
};

const upstreamMaterial = (spec: MapSpec): Material => {
  const { kind, maps, values, placement = {}, side = "front" } = spec;
  const { upstream: Upstream } = MATERIALS[kind];
  return new Upstream({
    ...values,
    side: SIDES[side],
    ...upstreamLayer(spec),
    ...upstreamGlow(spec),
    ...upstreamBend(spec),
    ...fillMaps(maps, upstreamMap(placement)),
  });
};

const portMaterial = (spec: MapSpec, id: string): PortMaterial => {
  const { kind, maps, values, placement = {}, side = "front", space = "tangent-space" } = spec;
  const { normalScale = UNIT, glow = NOTHING } = spec;
  return MATERIALS[kind].port({
    ...values,
    id,
    side,
    normalMapType: space,
    normalScale,
    clearcoatNormalScale: normalScale,
    emissive: { red: glow, green: glow, blue: glow },
    sheenColor: { red: 1, green: 1, blue: 1 },
    attenuationColor: FADE,
    ...fillMaps(maps, portMap(id, placement)),
  });
};

export const mapped = (name: string, spec: MapSpec): SurfaceCase => ({
  name: `${spec.kind} ${name}`,
  upstream: () => upstreamMaterial(spec),
  port: (id) => portMaterial(spec, id),
  lights: LIGHTS[spec.kind],
  hasFloor: spec.hasFloor ?? false,
});

/** @hime5 effect-three.pixel-match.map-cases */
export const MAP_CASES: readonly SurfaceCase[] = [
  mapped("map", { kind: "basic", maps: ["map"] }),
  mapped("srgb map", { kind: "basic", maps: ["map"], placement: { isSrgb: true } }),
  mapped("small map", {
    kind: "basic",
    maps: ["map"],
    placement: { repeat: { x: 9, y: 7 }, hasMips: true },
  }),
  mapped("small srgb map", {
    kind: "basic",
    maps: ["map"],
    placement: { isSrgb: true, repeat: { x: 9, y: 7 }, hasMips: true },
  }),
  mapped("map inside", { kind: "basic", maps: ["map"], side: "back" }),
  mapped("placed map", {
    kind: "basic",
    maps: ["map"],
    placement: { repeat: { x: 2, y: 3 }, offset: { x: 0.2, y: 0.1 }, rotation: 0.6 },
  }),
  mapped("movable map", {
    kind: "standard",
    maps: ["map", "roughnessMap"],
    placement: {
      repeat: { x: 2, y: 3 },
      offset: { x: 0.2, y: 0.1 },
      rotation: 0.6,
      isMovable: true,
    },
  }),
  mapped("map alpha", {
    kind: "basic",
    maps: ["map", "alphaMap"],
    values: { transparent: true },
  }),
  mapped("cut map", {
    kind: "standard",
    maps: ["map"],
    values: { alphaTest: 0.5 },
    hasFloor: true,
  }),
  mapped("baked light", {
    kind: "basic",
    maps: ["lightMap", "aoMap"],
    values: { lightMapIntensity: 2, aoMapIntensity: 0.8 },
  }),
  mapped("baked light", {
    kind: "lambert",
    maps: ["lightMap", "aoMap", "emissiveMap"],
    values: { lightMapIntensity: 2, aoMapIntensity: 0.8 },
    glow: 0.5,
  }),
  mapped("specular map", { kind: "phong", maps: ["specularMap"] }),
  mapped("gradient", { kind: "toon", maps: ["gradientMap"] }),
  mapped("image", { kind: "matcap", maps: ["matcap"] }),
  mapped("normal map", { kind: "normal", maps: ["normalMap"], normalScale: { x: 0.6, y: 0.8 } }),
  mapped("normal map inside", {
    kind: "normal",
    maps: ["normalMap"],
    normalScale: { x: 0.6, y: 0.8 },
    side: "back",
  }),
  mapped("normal map both sides", {
    kind: "normal",
    maps: ["normalMap"],
    normalScale: { x: 0.6, y: 0.8 },
    side: "double",
  }),
  mapped("flat normal map", {
    kind: "normal",
    maps: ["normalMap"],
    normalScale: { x: 0.6, y: 0.8 },
    values: { flatShading: true },
  }),
  mapped("object normal map", {
    kind: "normal",
    maps: ["normalMap"],
    normalScale: UNIT,
    space: "object-space",
  }),
  mapped("bump map", { kind: "normal", maps: ["bumpMap"], values: { bumpScale: 3 } }),
  mapped("bump map inside", {
    kind: "normal",
    maps: ["bumpMap"],
    values: { bumpScale: 3 },
    side: "back",
  }),
  mapped("displacement", {
    kind: "standard",
    maps: ["displacementMap"],
    values: { displacementScale: 0.4, displacementBias: -0.3 },
    hasFloor: true,
  }),
  mapped("surface maps", {
    kind: "standard",
    maps: ["map", "roughnessMap", "metalnessMap", "normalMap", "emissiveMap", "aoMap", "lightMap"],
    values: { roughness: 0.9, metalness: 0.9 },
    glow: 0.3,
  }),
  mapped("coat maps", {
    kind: "physical",
    maps: ["clearcoatMap", "clearcoatRoughnessMap", "clearcoatNormalMap"],
    values: { roughness: 0.7, clearcoat: 1, clearcoatRoughness: 0.5 },
  }),
  mapped("coat over bumps", {
    kind: "physical",
    maps: ["normalMap"],
    values: { roughness: 0.7, clearcoat: 1, clearcoatRoughness: 0.2 },
  }),
  mapped("sheen maps", {
    kind: "physical",
    maps: ["sheenColorMap", "sheenRoughnessMap"],
    values: { roughness: 0.7, sheen: 1, sheenRoughness: 0.8 },
  }),
  mapped("film maps", {
    kind: "physical",
    maps: ["iridescenceMap", "iridescenceThicknessMap"],
    values: { roughness: 0.3, iridescence: 1 },
  }),
  mapped("specular maps", {
    kind: "physical",
    maps: ["specularIntensityMap", "specularColorMap"],
    values: { roughness: 0.3, specularIntensity: 1 },
  }),
  mapped("anisotropy map", {
    kind: "physical",
    maps: ["anisotropyMap"],
    values: { roughness: 0.4, anisotropy: 0.8, anisotropyRotation: 0.5 },
  }),
  mapped("anisotropy over bumps", {
    kind: "physical",
    maps: ["normalMap"],
    values: { roughness: 0.4, anisotropy: 0.8, anisotropyRotation: 0.5 },
  }),
  mapped("anisotropy over a bump map", {
    kind: "physical",
    maps: ["bumpMap"],
    values: { roughness: 0.4, anisotropy: 0.8, bumpScale: 3 },
  }),
  mapped("rough diffuse map", {
    kind: "physical",
    maps: ["diffuseRoughnessMap"],
    values: { roughness: 0.7, diffuseRoughness: 1 },
  }),
];
