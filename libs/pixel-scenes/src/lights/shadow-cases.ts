import { GpuRenderer } from "@effect-three/renderer/renderer";
import {
  directionalLight,
  pointLight,
  shadowConfig,
  spotLight,
} from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { Array as EffArray, Effect } from "effect";
import {
  BasicShadowMap,
  DirectionalLight,
  MeshStandardNodeMaterial,
  PCFShadowMap,
  PointLight,
  SpotLight,
  VSMShadowMap,
} from "three/webgpu";

import { ambient } from "#/materials/index.ts";
import type { LightPair, SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.shadow-filters */
const FILTERS = { basic: BasicShadowMap, pcf: PCFShadowMap, vsm: VSMShadowMap } as const;

/** @hime5 effect-three.pixel-match.shadow-values */
interface ShadowValues {
  readonly bias: number;
  readonly normalBias: number;
  readonly radius: number;
  readonly intensity: number;
  readonly blurSamples: number;
}

/** @hime5 effect-three.pixel-match.shadow-recipe */
interface ShadowRecipe {
  readonly name: string;
  readonly filter: keyof typeof FILTERS;
  readonly lights: readonly LightName[];
  readonly values?: Partial<ShadowValues>;
}

/** @hime5 effect-three.pixel-match.shadow-light-values */
const LIGHTS = {
  sun: { position: { x: 2, y: 3, zz: 1.5 }, intensity: 2.5 },
  lamp: {
    position: { x: -2, y: 3.5, zz: 1 },
    intensity: 60,
    distance: 12,
    decay: 2,
    angle: 0.5,
    penumbra: 0.4,
  },
  bulb: { position: { x: 1.6, y: 2.6, zz: 1.4 }, intensity: 40, distance: 14, decay: 2 },
} as const;

type LightName = keyof typeof LIGHTS;

/** @hime5 effect-three.pixel-match.shadow-map-size */
const MAP_SIZE = 256;

/** @hime5 effect-three.pixel-match.shadow-ambient */
const AMBIENT = 0.3;

/** @hime5 effect-three.pixel-match.shadow-default-values */
const PLAIN: ShadowValues = {
  bias: -0.005,
  normalBias: 0,
  radius: 1,
  intensity: 1,
  blurSamples: 8,
};

/** @hime5 effect-three.pixel-match.shadow-upstream-light */
type UpstreamLight = DirectionalLight | PointLight | SpotLight;

const upstreamLight = (kind: LightName): UpstreamLight => {
  if (kind === "sun") {
    return new DirectionalLight("white", LIGHTS.sun.intensity);
  }
  if (kind === "bulb") {
    const { bulb } = LIGHTS;
    return new PointLight("white", bulb.intensity, bulb.distance, bulb.decay);
  }
  const { intensity, distance, angle, penumbra, decay } = LIGHTS.lamp;
  return new SpotLight("white", intensity, distance, angle, penumbra, decay);
};

const shadowLight = (recipe: ShadowRecipe, kind: LightName): LightPair => {
  const values = { ...PLAIN, ...recipe.values };
  return {
    upstream: (): UpstreamLight => {
      const light = upstreamLight(kind);
      const { x: px, y: py, zz } = LIGHTS[kind].position;
      light.position.set(px, py, zz);
      light.castShadow = true;
      light.shadow.mapSize.set(MAP_SIZE, MAP_SIZE);
      Object.assign(light.shadow, values);
      return light;
    },
    port: (): ReturnType<LightPair["port"]> => {
      const { filter } = recipe;
      const shadow = shadowConfig({ enabled: true, filter, mapSize: MAP_SIZE, ...values });
      if (kind === "sun") {
        return directionalLight({ id: kind, ...LIGHTS.sun, shadow });
      }
      if (kind === "bulb") {
        return pointLight({ id: kind, ...LIGHTS.bulb, shadow });
      }
      return spotLight({ id: kind, ...LIGHTS.lamp, shadow });
    },
  };
};

const shadowCase = (recipe: ShadowRecipe): SurfaceCase => ({
  name: recipe.name,
  hasFloor: true,
  upstream: () => new MeshStandardNodeMaterial({ color: "white", roughness: 1 }),
  port: (id) => standardMaterial({ id, roughness: 1 }),
  lights: [
    ...EffArray.map((kind: LightName) => shadowLight(recipe, kind))(recipe.lights),
    ambient(AMBIENT),
  ],
  before: {
    upstream: (renderer): void => {
      Object.assign(renderer.shadowMap, { enabled: true, type: FILTERS[recipe.filter] });
    },
    port: GpuRenderer.pipe(Effect.flatMap((renderer) => renderer.setShadowMapEnabled(true))),
  },
});

/** @hime5 effect-three.pixel-match.shadow-recipes */
const RECIPES: readonly ShadowRecipe[] = [
  { name: "sun shadow, one tap", filter: "basic", lights: ["sun"] },
  { name: "sun shadow, filtered", filter: "pcf", lights: ["sun"] },
  { name: "wide shadow filter", filter: "pcf", lights: ["sun"], values: { radius: 4 } },
  { name: "faint shadow", filter: "pcf", lights: ["sun"], values: { intensity: 0.4 } },
  {
    name: "shadow with a normal bias",
    filter: "pcf",
    lights: ["sun"],
    values: { bias: 0, normalBias: 0.05 },
  },
  { name: "shadow without a bias", filter: "basic", lights: ["sun"], values: { bias: 0 } },
  { name: "lamp shadow, one tap", filter: "basic", lights: ["lamp"] },
  { name: "lamp shadow, filtered", filter: "pcf", lights: ["lamp"] },
  { name: "two shadows at once", filter: "pcf", lights: ["lamp", "sun"] },
  { name: "bulb shadow, one tap", filter: "basic", lights: ["bulb"] },
  { name: "bulb shadow, filtered", filter: "pcf", lights: ["bulb"] },
  { name: "wide bulb shadow filter", filter: "pcf", lights: ["bulb"], values: { radius: 4 } },
  { name: "bulb shadow without a bias", filter: "basic", lights: ["bulb"], values: { bias: 0 } },
  { name: "bulb and sun shadows", filter: "pcf", lights: ["bulb", "sun"] },
  { name: "sun variance shadow", filter: "vsm", lights: ["sun"], values: { radius: 4 } },
  {
    name: "lamp variance shadow",
    filter: "vsm",
    lights: ["lamp"],
    values: { radius: 6, blurSamples: 16 },
  },
  { name: "bulb variance shadow", filter: "vsm", lights: ["bulb"] },
];

/** @hime5 effect-three.pixel-match.shadow-cases */
export const SHADOW_CASES: readonly SurfaceCase[] = EffArray.map(shadowCase)(RECIPES);
