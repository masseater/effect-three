import {
  basicMaterial,
  lambertMaterial,
  phongMaterial,
  physicalMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { createCubeTextureHandle, dataTexture } from "@effect-three/shading/textures";
import { tslCubeTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Predicate, Record as EffRecord } from "effect";
import { cubeTexture, vec3 } from "three/tsl";
import {
  AddOperation,
  ClampToEdgeWrapping,
  CubeReflectionMapping,
  CubeRefractionMapping,
  CubeTexture,
  DataTexture,
  EquirectangularReflectionMapping,
  EquirectangularRefractionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  MeshPhongNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  MixOperation,
  MultiplyOperation,
  RGBAFormat,
} from "three/webgpu";

import { ALL_LIGHTS } from "#/materials/index.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { DEPTH_MATERIAL_CASES } from "./depth-cases.ts";

/** @hime5 effect-three.pixel-match.reflection-cases.sample-table */
const SAMPLE = { half: 0.5, n2: 2, n4: 4, n6: 6 } as const;

/** @hime5 effect-three.pixel-match.reflection-size */
const SIZE = { face: 16, sheetWidth: 64, sheetHeight: 32 } as const;

/** @hime5 effect-three.pixel-match.reflection-level */
const LEVEL = { middle: 130, swing: 110, opaque: 255 } as const;

const texel = (column: number, row: number, seed: number): readonly number[] => {
  const wave = (turn: number): number =>
    Math.round(LEVEL.middle + LEVEL.swing * Math.sin(turn + seed));
  return [
    wave(column * SAMPLE.half),
    wave(row * SAMPLE.half + seed),
    wave(column + row),
    LEVEL.opaque,
  ];
};

const paint = (
  size: Readonly<{ width: number; height: number }>,
  seed: number,
): Uint8Array<ArrayBuffer> =>
  new Uint8Array(
    EffArray.makeBy(size.width * size.height, (index) =>
      texel(index % size.width, Math.trunc(index / size.width), seed),
    ).flat(),
  );

/** @hime5 effect-three.pixel-match.reflection-faces */
const FACES = EffArray.makeBy(SAMPLE.n6, (face) =>
  paint({ width: SIZE.face, height: SIZE.face }, face),
);

/** @hime5 effect-three.pixel-match.reflection-sheet */
const SHEET = EffArray.makeBy(SIZE.sheetHeight, (row) =>
  EffArray.makeBy(SIZE.sheetWidth, (column) => {
    const turn = ((Math.PI + Math.PI) / SIZE.sheetWidth) * column;
    return texel(SAMPLE.n4 * Math.sin(turn), row * SAMPLE.half, SAMPLE.n2);
  }).flat(),
).flat();

/** @hime5 effect-three.pixel-match.reflection-source */
type ReflectionSource = "cube" | "bent-cube" | "sheet" | "bent-sheet";

const upstreamCube = (isBent: boolean): CubeTexture => {
  const images = EffArray.map((face: Uint8Array<ArrayBuffer>) => {
    const image = new DataTexture(face, SIZE.face, SIZE.face, RGBAFormat);
    image.needsUpdate = true;
    return image;
  })(FACES);
  const mapping = { true: CubeRefractionMapping, false: CubeReflectionMapping } as const;
  return Object.assign(new CubeTexture(images, mapping[`${isBent}`]), {
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    needsUpdate: true,
  });
};

const upstreamSheet = (isBent: boolean): DataTexture => {
  const mapping = {
    true: EquirectangularRefractionMapping,
    false: EquirectangularReflectionMapping,
  } as const;
  const sheet = new DataTexture(
    new Uint8Array(SHEET),
    SIZE.sheetWidth,
    SIZE.sheetHeight,
    RGBAFormat,
  );
  return Object.assign(sheet, {
    mapping: mapping[`${isBent}`],
    wrapS: ClampToEdgeWrapping,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    needsUpdate: true,
  });
};

/** @hime5 effect-three.pixel-match.upstream-sources */
export const UPSTREAM_SOURCES: Readonly<Record<ReflectionSource, () => CubeTexture | DataTexture>> =
  {
    cube: () => upstreamCube(false),
    "bent-cube": () => upstreamCube(true),
    sheet: () => upstreamSheet(false),
    "bent-sheet": () => upstreamSheet(true),
  };

type PortMap = NonNullable<NonNullable<Parameters<typeof basicMaterial>[0]>["envMap"]>;

const portCube = (
  mapping: Extract<ReturnType<typeof dataTexture>["mapping"], `cube-${string}`>,
): ReturnType<typeof createCubeTextureHandle> =>
  createCubeTextureHandle({ id: `reflect-${mapping}`, size: SIZE.face, faces: FACES, mapping });

export const portSheet = (
  mapping: Extract<ReturnType<typeof dataTexture>["mapping"], `equirectangular-${string}`>,
): ReturnType<typeof dataTexture> =>
  dataTexture({
    id: `reflect-${mapping}`,
    width: SIZE.sheetWidth,
    height: SIZE.sheetHeight,
    data: new Uint8Array(SHEET),
    minFilter: "linear",
    magFilter: "linear",
    mapping,
  });

/** @hime5 effect-three.pixel-match.port-sources */
export const PORT_SOURCES: Readonly<Record<ReflectionSource, PortMap>> = {
  cube: portCube("cube-reflection"),
  "bent-cube": portCube("cube-refraction"),
  sheet: portSheet("equirectangular-reflection"),
  "bent-sheet": portSheet("equirectangular-refraction"),
};

/** @hime5 effect-three.pixel-match.reflection-makers */
const MAKERS = {
  basic: { upstream: () => new MeshBasicNodeMaterial(), port: basicMaterial },
  lambert: { upstream: () => new MeshLambertNodeMaterial(), port: lambertMaterial },
  phong: { upstream: () => new MeshPhongNodeMaterial(), port: phongMaterial },
  standard: { upstream: () => new MeshStandardNodeMaterial(), port: standardMaterial },
  physical: { upstream: () => new MeshPhysicalNodeMaterial(), port: physicalMaterial },
} as const;

/** @hime5 effect-three.pixel-match.combines */
const COMBINES = { multiply: MultiplyOperation, mix: MixOperation, add: AddOperation } as const;

/** @hime5 effect-three.pixel-match.reflection-recipe */
interface ReflectionRecipe {
  readonly name: string;
  readonly kind: keyof typeof MAKERS;
  readonly source: ReflectionSource;
  readonly values?: Readonly<Record<string, number>>;
  readonly combine?: keyof typeof COMBINES;
  readonly turn?: Readonly<{ x: number; y: number; zz: number }>;
}

/** @hime5 effect-three.pixel-match.reflection-tint */
const TINT = { red: 0.8, green: 0.5, blue: 0.3 } as const;

const reflectionCase = ({
  name,
  kind,
  source,
  values = {},
  combine = "multiply",
  turn = { x: 0, y: 0, zz: 0 },
}: ReflectionRecipe): SurfaceCase => ({
  name,
  upstream: (): ReturnType<SurfaceCase["upstream"]> => {
    const material = MAKERS[kind].upstream();
    material.color.setRGB(TINT.red, TINT.green, TINT.blue);
    material.envMapRotation.set(turn.x, turn.y, turn.zz);
    return Object.assign(material, values, {
      envMap: UPSTREAM_SOURCES[source](),
      combine: COMBINES[combine],
    });
  },
  port: (id) =>
    MAKERS[kind].port({
      id,
      color: TINT,
      ...values,
      envMap: PORT_SOURCES[source],
      envMapRotation: { ...turn, order: "XYZ" },
      combine,
    }),
  lights: ALL_LIGHTS,
});

/** @hime5 effect-three.pixel-match.reflection-turn */
const TURN = { x: 0.3, y: 1.1, zz: -0.4 } as const;

/** @hime5 effect-three.pixel-match.reflection-recipes */
const RECIPES: readonly ReflectionRecipe[] = [
  { name: "mirror ball", kind: "basic", source: "cube" },
  { name: "half mirror ball", kind: "basic", source: "cube", values: { reflectivity: 0.5 } },
  { name: "mixed mirror", kind: "basic", source: "cube", combine: "mix" },
  {
    name: "added mirror",
    kind: "basic",
    source: "cube",
    combine: "add",
    values: { reflectivity: 0.4 },
  },
  { name: "turned mirror", kind: "basic", source: "cube", combine: "mix", turn: TURN },
  {
    name: "bent mirror",
    kind: "basic",
    source: "bent-cube",
    combine: "mix",
    values: { refractionRatio: 0.7 },
  },
  { name: "sky mirror", kind: "basic", source: "sheet", combine: "mix" },
  { name: "bent sky mirror", kind: "basic", source: "bent-sheet", combine: "mix" },
  { name: "lambert mirror", kind: "lambert", source: "cube" },
  {
    name: "phong mirror",
    kind: "phong",
    source: "cube",
    combine: "add",
    values: { reflectivity: 0.3, emissiveIntensity: 1 },
  },
  {
    name: "chrome in a cube",
    kind: "standard",
    source: "cube",
    values: { metalness: 1, roughness: 0.15 },
  },
  {
    name: "dull metal in a cube",
    kind: "standard",
    source: "cube",
    values: { metalness: 1, roughness: 0.6, envMapIntensity: 0.5 },
    turn: TURN,
  },
  { name: "chalk under a sky", kind: "standard", source: "sheet", values: { roughness: 1 } },
  {
    name: "lacquer under a sky",
    kind: "physical",
    source: "sheet",
    values: { metalness: 1, roughness: 0.3, clearcoat: 1 },
    turn: TURN,
  },
];

/** @hime5 effect-three.pixel-match.surrounded-metal */
const METAL = { metalness: 1, roughness: 0.25 } as const;

/** @hime5 effect-three.pixel-match.glow */
const GLOW = { red: 0.4, green: 0.2, blue: 0.1 } as const;

/** @hime5 effect-three.pixel-match.environment-node-cases */
const NODE_RECIPES: Readonly<Record<string, SurfaceCase["upstream"]>> = {
  "glow all around": () =>
    Object.assign(new MeshStandardNodeMaterial(), {
      envNode: vec3(GLOW.red, GLOW.green, GLOW.blue),
    }),
  "cube in a node": () =>
    Object.assign(new MeshStandardNodeMaterial(), { envNode: cubeTexture(upstreamCube(false)) }),
  "cube as a color": () =>
    Object.assign(new MeshBasicNodeMaterial(), { colorNode: cubeTexture(upstreamCube(false)) }),
};

/** @hime5 effect-three.pixel-match.environment-node-ports */
const NODE_PORTS: Readonly<Record<string, SurfaceCase["port"]>> = {
  "glow all around": (id) => {
    const made = standardMaterial({ id });
    const envNode = EffArray.head([tslVec3(GLOW.red, GLOW.green, GLOW.blue)]);
    return { ...made, hooks: { ...made.hooks, envNode } };
  },
  "cube in a node": (id) => {
    const made = standardMaterial({ id });
    const envNode = EffArray.head([tslCubeTexture(PORT_SOURCES.cube)]);
    return { ...made, hooks: { ...made.hooks, envNode } };
  },
  "cube as a color": (id) => {
    const made = basicMaterial({ id });
    const colorNode = EffArray.head([tslCubeTexture(PORT_SOURCES.cube)]);
    return { ...made, hooks: { ...made.hooks, colorNode } };
  },
};

const nodeCases = (): readonly SurfaceCase[] => {
  const cases: SurfaceCase[] = [];
  for (const [name, port] of EffRecord.toEntries(NODE_PORTS)) {
    const upstream = NODE_RECIPES[name];
    if (Predicate.isNotUndefined(upstream)) {
      cases.push({ name, upstream, port, lights: [] });
    }
  }
  return cases;
};

const surroundedCase = (source: ReflectionSource): SurfaceCase => ({
  name: `steel inside a ${source}`,
  upstream: () =>
    new MeshStandardNodeMaterial({ metalness: METAL.metalness, roughness: METAL.roughness }),
  port: (id) => standardMaterial({ id, ...METAL }),
  lights: [],
  environment: {
    upstream: (_renderer, scene): void => {
      scene.environment = UPSTREAM_SOURCES[source]();
      scene.environmentIntensity = SAMPLE.half;
      scene.environmentRotation.set(TURN.x, TURN.y, TURN.zz);
    },
    port: Effect.succeed({
      map: PORT_SOURCES[source],
      intensity: 0.5,
      rotation: { ...TURN, order: "XYZ" as const },
    }),
  },
});

/** @hime5 effect-three.pixel-match.reflection-cases */
export const REFLECTION_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(reflectionCase)(RECIPES),
  ...nodeCases(),
  surroundedCase("cube"),
  surroundedCase("sheet"),
  ...DEPTH_MATERIAL_CASES,
];
