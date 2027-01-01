import {
  ambientLight,
  directionalLight,
  hemisphereLight,
  pointLight,
} from "@effect-three/shading/lights";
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
import {
  AmbientLight,
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  MeshMatcapNodeMaterial,
  MeshNormalNodeMaterial,
  MeshPhongNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  MeshToonNodeMaterial,
  PointLight,
} from "three/webgpu";
import type { MeshPhysicalNodeMaterialParameters } from "three/webgpu";

import type { LightPair, SurfaceCase } from "./scenes.ts";

/** @hime5 effect-three.pixel-match.rgb */
interface RgbColor {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

/** @hime5 effect-three.pixel-match.base-color */
const BASE: RgbColor = { red: 0.8, green: 0.2, blue: 0.1 };

/** @hime5 effect-three.pixel-match.sheen-color */
const SHEEN: RgbColor = { red: 0.2, green: 0.5, blue: 0.9 };

/** @hime5 effect-three.pixel-match.sky-color */
const SKY: RgbColor = { red: 0.25, green: 0.4, blue: 1 };

/** @hime5 effect-three.pixel-match.ground-color */
const GROUND: RgbColor = { red: 0.03, green: 0.015, blue: 0.006 };

/** @hime5 effect-three.pixel-match.sun-values */
const SUN_VALUES = { intensity: 2.5, position: { x: 2, y: 3, zz: 4 } } as const;

/** @hime5 effect-three.pixel-match.lamp-values */
const LAMP_VALUES = {
  intensity: 20,
  distance: 10,
  decay: 2,
  position: { x: 1, y: 2, zz: 2 },
} as const;

/** @hime5 effect-three.pixel-match.levels */
const LEVELS = { full: 1, double: 2, low: 0.3 } as const;

/** @hime5 effect-three.pixel-match.film-ior */
const FILM_IOR = { thin: 1.3, thick: 1.6 } as const;

/** @hime5 effect-three.pixel-match.white */
const WHITE: RgbColor = { red: 1, green: 1, blue: 1 };

const upstreamColor = (color: RgbColor): Color =>
  new Color().setRGB(color.red, color.green, color.blue);

/** @hime5 effect-three.pixel-match.sun */
export const SUN: LightPair = {
  upstream: () => {
    const light = new DirectionalLight(upstreamColor(WHITE), SUN_VALUES.intensity);
    const { x: px, y: py, zz } = SUN_VALUES.position;
    light.position.set(px, py, zz);
    return light;
  },
  port: () => directionalLight(SUN_VALUES),
};

export const ambient = (intensity: number): LightPair => ({
  upstream: () => new AmbientLight(upstreamColor(WHITE), intensity),
  port: () => ambientLight({ intensity }),
});

const hemisphere = (intensity: number): LightPair => ({
  upstream: () => new HemisphereLight(upstreamColor(SKY), upstreamColor(GROUND), intensity),
  port: () => hemisphereLight({ color: SKY, groundColor: GROUND, intensity }),
});

/** @hime5 effect-three.pixel-match.lamp */
export const LAMP: LightPair = {
  upstream: () => {
    const light = new PointLight(
      upstreamColor(WHITE),
      LAMP_VALUES.intensity,
      LAMP_VALUES.distance,
      LAMP_VALUES.decay,
    );
    const { x: px, y: py, zz } = LAMP_VALUES.position;
    light.position.set(px, py, zz);
    return light;
  },
  port: () => pointLight(LAMP_VALUES),
};

/** @hime5 effect-three.pixel-match.all-lights */
export const ALL_LIGHTS: readonly LightPair[] = [SUN, hemisphere(LEVELS.full), ambient(LEVELS.low)];

type PhysicalValues = Readonly<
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
    | "retroreflectivity"
    | "diffuseRoughness"
    | "ior"
    | "specularIntensity"
  >
>;

const physical = (
  name: string,
  values: PhysicalValues,
  iridescenceIor: number = FILM_IOR.thin,
): SurfaceCase => ({
  name: `physical ${name}`,
  upstream: () =>
    new MeshPhysicalNodeMaterial({
      ...values,
      color: upstreamColor(BASE),
      sheenColor: upstreamColor(SHEEN),
      iridescenceIOR: iridescenceIor,
    }),
  port: (id) => physicalMaterial({ ...values, id, color: BASE, sheenColor: SHEEN, iridescenceIor }),
  lights: ALL_LIGHTS,
});

const standard = (
  name: string,
  values: Readonly<{ roughness: number; metalness?: number; flatShading?: boolean }>,
  lights: readonly LightPair[],
): SurfaceCase => ({
  name: `standard ${name}`,
  upstream: () => new MeshStandardNodeMaterial({ ...values, color: upstreamColor(BASE) }),
  port: (id) => standardMaterial({ ...values, id, color: BASE }),
  lights,
});

const lambert = (name: string, lights: readonly LightPair[]): SurfaceCase => ({
  name: `lambert ${name}`,
  upstream: () => new MeshLambertNodeMaterial({ color: upstreamColor(BASE) }),
  port: (id) => lambertMaterial({ id, color: BASE }),
  lights,
});

/** @hime5 effect-three.pixel-match.surface-cases */
export const SURFACE_CASES: readonly SurfaceCase[] = [
  {
    name: "basic",
    upstream: () => new MeshBasicNodeMaterial({ color: upstreamColor(BASE) }),
    port: (id) => basicMaterial({ id, color: BASE }),
    lights: [],
  },
  {
    name: "normal",
    upstream: () => new MeshNormalNodeMaterial(),
    port: (id) => normalMaterial({ id }),
    lights: [],
  },
  {
    name: "normal double side",
    upstream: () => new MeshNormalNodeMaterial({ side: DoubleSide }),
    port: (id) => normalMaterial({ id, side: "double" }),
    lights: [],
  },
  {
    name: "matcap",
    upstream: () => new MeshMatcapNodeMaterial({ color: upstreamColor(BASE) }),
    port: (id) => matcapMaterial({ id, color: BASE }),
    lights: [],
  },
  lambert("sun", [SUN]),
  lambert("ambient", [ambient(LEVELS.full)]),
  {
    name: "lambert back side",
    upstream: () => new MeshLambertNodeMaterial({ color: upstreamColor(BASE), side: BackSide }),
    port: (id) => lambertMaterial({ id, color: BASE, side: "back" }),
    lights: [SUN],
  },
  {
    name: "phong",
    upstream: () => new MeshPhongNodeMaterial({ color: upstreamColor(BASE) }),
    port: (id) => phongMaterial({ id, color: BASE }),
    lights: [SUN],
  },
  {
    name: "toon",
    upstream: () => new MeshToonNodeMaterial({ color: upstreamColor(BASE) }),
    port: (id) => toonMaterial({ id, color: BASE }),
    lights: [SUN],
  },
  standard("sun", { roughness: 0.4, metalness: 0.2 }, [SUN]),
  standard("metal", { roughness: 0.3, metalness: 1 }, [SUN]),
  standard("flat", { roughness: 0.5, flatShading: true }, [SUN]),
  standard("ambient", { roughness: 0.4 }, [ambient(LEVELS.full)]),
  standard("hemisphere", { roughness: 0.4 }, [hemisphere(LEVELS.double)]),
  standard("point", { roughness: 0.4 }, [LAMP]),
  physical("clearcoat", { roughness: 0.6, clearcoat: 1, clearcoatRoughness: 0.1 }),
  physical("sheen", { roughness: 0.6, sheen: 1, sheenRoughness: 0.4 }),
  physical("iridescence", { roughness: 0.3, iridescence: 1 }),
  physical("iridescent metal", { roughness: 0.3, metalness: 1, iridescence: 0.7 }, FILM_IOR.thick),
  physical("anisotropy", { roughness: 0.3, metalness: 0.5, anisotropy: 0.8 }),
  physical("turned anisotropy", { roughness: 0.3, anisotropy: 0.6, anisotropyRotation: 0.7 }),
  physical("retroreflection", { roughness: 0.4, retroreflectivity: 0.8 }),
  physical("rough diffuse", { roughness: 0.7, diffuseRoughness: 0.8 }),
  physical("ior", { roughness: 0.3, ior: 2, specularIntensity: 0.7 }),
  physical("every layer", {
    roughness: 0.4,
    metalness: 0.3,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
    sheen: 0.5,
    sheenRoughness: 0.5,
    iridescence: 0.4,
    anisotropy: 0.4,
    retroreflectivity: 0.3,
    diffuseRoughness: 0.4,
  }),
];
