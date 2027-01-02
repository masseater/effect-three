import { HALF } from "@effect-three/core/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { dataTexture } from "@effect-three/shading/textures";
import { boxGeometry, sphereGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { Array as EffArray } from "effect";
import {
  AlwaysDepth,
  AlwaysStencilFunc,
  BoxGeometry,
  Color,
  ConstantAlphaFactor,
  ConstantColorFactor,
  CustomBlending,
  DataTexture,
  DecrementStencilOp,
  DecrementWrapStencilOp,
  EqualDepth,
  EqualStencilFunc,
  GreaterDepth,
  GreaterEqualDepth,
  GreaterStencilFunc,
  IncrementStencilOp,
  IncrementWrapStencilOp,
  InvertStencilOp,
  KeepStencilOp,
  LessDepth,
  LessEqualDepth,
  LessStencilFunc,
  LinearFilter,
  LinearMipmapNearestFilter,
  MaxEquation,
  Mesh,
  MeshBasicNodeMaterial,
  MinEquation,
  NearestFilter,
  NearestMipmapLinearFilter,
  NearestMipmapNearestFilter,
  NeverDepth,
  NotEqualDepth,
  NotEqualStencilFunc,
  OneFactor,
  OneMinusConstantAlphaFactor,
  OneMinusConstantColorFactor,
  RepeatWrapping,
  ReplaceStencilOp,
  SphereGeometry,
  ZeroFactor,
  ZeroStencilOp,
} from "three/webgpu";
import type { MeshBasicMaterialParameters } from "three/webgpu";

import { BEFORE_WALL } from "./draw-cases.ts";
import { MAP_DATA } from "./map-cases.ts";
import type { SurfaceCase } from "./scenes.ts";

/** @hime5 effect-three.pixel-match.raster-least-lit */
const VIEW_LIT = 500;

type PortOptions = NonNullable<Parameters<typeof basicMaterial>[0]>;

/** @hime5 effect-three.pixel-match.raster-recipe */
interface RasterRecipe {
  readonly name: string;
  readonly upstream: MeshBasicMaterialParameters;
  readonly port: PortOptions;
}

/** @hime5 effect-three.pixel-match.raster-veil */
const VEIL = { red: 0.7, green: 0.2, blue: 0.5 } as const;

/** @hime5 effect-three.pixel-match.raster-constant */
const CONSTANT = { color: { red: 0.25, green: 0.6, blue: 0.9 }, alpha: 0.35 } as const;

const upstreamVeil = (options: MeshBasicMaterialParameters): MeshBasicNodeMaterial => {
  const material = new MeshBasicNodeMaterial(options);
  material.color.setRGB(VEIL.red, VEIL.green, VEIL.blue);
  return material;
};

const wallCase = ({ name, upstream, port }: RasterRecipe): SurfaceCase => ({
  name,
  upstream: () => upstreamVeil({ opacity: HALF, ...upstream }),
  port: (id) => basicMaterial({ id, color: VEIL, opacity: HALF, ...port }),
  lights: [],
  leastLit: VIEW_LIT,
  scene: BEFORE_WALL,
});

/** @hime5 effect-three.pixel-match.raster-constant-factors */
const CONSTANT_FACTORS = [
  {
    name: "constant color",
    src: { upstream: ConstantColorFactor, port: "constant-color" },
    dst: { upstream: OneMinusConstantColorFactor, port: "one-minus-constant-color" },
  },
  {
    name: "constant alpha",
    src: { upstream: ConstantAlphaFactor, port: "constant-alpha" },
    dst: { upstream: OneMinusConstantAlphaFactor, port: "one-minus-constant-alpha" },
  },
] as const;

/** @hime5 effect-three.pixel-match.raster-constant-recipes */
const CONSTANT_RECIPES: readonly RasterRecipe[] = EffArray.map(
  ({ name, src, dst }: (typeof CONSTANT_FACTORS)[number]) => ({
    name: `${name} blending`,
    upstream: {
      transparent: true,
      blending: CustomBlending,
      blendSrc: src.upstream,
      blendDst: dst.upstream,
      blendColor: new Color(CONSTANT.color.red, CONSTANT.color.green, CONSTANT.color.blue),
      blendAlpha: CONSTANT.alpha,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    },
    port: {
      transparent: true,
      blending: "custom" as const,
      blendSrc: src.port,
      blendDst: dst.port,
      blendColor: CONSTANT.color,
      blendAlpha: CONSTANT.alpha,
      blendSrcAlpha: "zero" as const,
      blendDstAlpha: "one" as const,
    },
  }),
)(CONSTANT_FACTORS);

/** @hime5 effect-three.pixel-match.raster-extremes */
const EXTREMES = [
  { upstream: MinEquation, port: "min" },
  { upstream: MaxEquation, port: "max" },
] as const;

/** @hime5 effect-three.pixel-match.raster-extreme-recipes */
const EXTREME_RECIPES: readonly RasterRecipe[] = EffArray.map(
  ({ upstream, port }: (typeof EXTREMES)[number]) => ({
    name: `${port} blending`,
    upstream: {
      transparent: true,
      blending: CustomBlending,
      blendEquation: upstream,
      blendEquationAlpha: MaxEquation,
    },
    port: {
      transparent: true,
      blending: "custom" as const,
      blendEquation: port,
      blendEquationAlpha: "max" as const,
    },
  }),
)(EXTREMES);

/** @hime5 effect-three.pixel-match.raster-depths */
const DEPTHS = [
  { upstream: NeverDepth, port: "never" },
  { upstream: AlwaysDepth, port: "always" },
  { upstream: LessDepth, port: "less" },
  { upstream: LessEqualDepth, port: "less-equal" },
  { upstream: EqualDepth, port: "equal" },
  { upstream: GreaterEqualDepth, port: "greater-equal" },
  { upstream: GreaterDepth, port: "greater" },
  { upstream: NotEqualDepth, port: "not-equal" },
] as const;

/** @hime5 effect-three.pixel-match.raster-depth-recipes */
const DEPTH_RECIPES: readonly RasterRecipe[] = EffArray.map(
  ({ upstream, port }: (typeof DEPTHS)[number]) => ({
    name: `${port} depth`,
    upstream: { transparent: true, depthFunc: upstream },
    port: { transparent: true, depthFunc: port },
  }),
)(DEPTHS);

/** @hime5 effect-three.pixel-match.raster-funcs */
const FUNCS = {
  always: AlwaysStencilFunc,
  equal: EqualStencilFunc,
  "not-equal": NotEqualStencilFunc,
  less: LessStencilFunc,
  greater: GreaterStencilFunc,
} as const;

/** @hime5 effect-three.pixel-match.raster-ops */
const OPS = {
  keep: KeepStencilOp,
  zero: ZeroStencilOp,
  replace: ReplaceStencilOp,
  invert: InvertStencilOp,
  "increment-clamp": IncrementStencilOp,
  "decrement-clamp": DecrementStencilOp,
  "increment-wrap": IncrementWrapStencilOp,
  "decrement-wrap": DecrementWrapStencilOp,
} as const;

/** @hime5 effect-three.pixel-match.raster-stencil */
interface StencilRule {
  readonly func: keyof typeof FUNCS;
  readonly ref: number;
  readonly pass?: keyof typeof OPS;
  readonly depthFail?: keyof typeof OPS;
  readonly fail?: keyof typeof OPS;
  readonly readMask?: number;
  readonly writeMask?: number;
  readonly isHidden?: boolean;
}

/** @hime5 effect-three.pixel-match.raster-rule-defaults */
const RULE_DEFAULTS = {
  pass: "keep",
  depthFail: "keep",
  fail: "keep",
  readMask: 255,
  writeMask: 255,
  isHidden: false,
} as const;

const upstreamRule = (rule: StencilRule): MeshBasicMaterialParameters => {
  const full = { ...RULE_DEFAULTS, ...rule };
  return {
    colorWrite: !full.isHidden,
    stencilWrite: true,
    stencilFunc: FUNCS[full.func],
    stencilRef: full.ref,
    stencilFuncMask: full.readMask,
    stencilWriteMask: full.writeMask,
    stencilFail: OPS[full.fail],
    stencilZFail: OPS[full.depthFail],
    stencilZPass: OPS[full.pass],
  };
};

const portRule = (rule: StencilRule): PortOptions => {
  const full = { ...RULE_DEFAULTS, ...rule };
  return {
    colorWrite: !full.isHidden,
    stencilWrite: true,
    stencilFunc: full.func,
    stencilRef: full.ref,
    stencilFuncMask: full.readMask,
    stencilWriteMask: full.writeMask,
    stencilFail: full.fail,
    stencilZFail: full.depthFail,
    stencilZPass: full.pass,
  };
};

/** @hime5 effect-three.pixel-match.raster-stencil-recipe */
interface StencilRecipe {
  readonly name: string;
  readonly writers: readonly StencilRule[];
  readonly reader: StencilRule;
}

/** @hime5 effect-three.pixel-match.raster-stencil-view */
const STENCIL_VIEW = {
  slab: { width: 0.9, height: 1.5, depth: 0.3 },
  slabAt: { x: 0.35, y: 0.15, zz: 0.9 },
  slabStep: 0.45,
  ball: { radius: 1, widthSegments: 32, heightSegments: 16 },
  slabColor: { red: 0.2, green: 0.5, blue: 0.9 },
} as const;

const placeSlab = (
  mesh: Pick<ReturnType<typeof createMesh>, "position" | "renderOrder"> | Mesh,
  index: number,
): void => {
  const { slabAt, slabStep } = STENCIL_VIEW;
  mesh.position.set(slabAt.x - index * slabStep, slabAt.y, slabAt.zz - index * slabStep);
  mesh.renderOrder = index;
};

const upstreamSlab = (rule: StencilRule, index: number): Mesh => {
  const { width, height, depth } = STENCIL_VIEW.slab;
  const { red, green, blue } = STENCIL_VIEW.slabColor;
  const material = new MeshBasicNodeMaterial({ ...upstreamRule(rule), depthWrite: false });
  material.color.setRGB(red, green, blue);
  const slab = new Mesh(new BoxGeometry(width, height, depth), material);
  placeSlab(slab, index);
  return slab;
};

const portSlab = (rule: StencilRule, index: number): ReturnType<typeof createMesh> => {
  const material = basicMaterial({
    id: `slab-${String(index)}`,
    color: STENCIL_VIEW.slabColor,
    depthWrite: false,
    ...portRule(rule),
  });
  const slab = createMesh(boxGeometry(STENCIL_VIEW.slab), material);
  placeSlab(slab, index);
  return slab;
};

const stencilCase = ({ name, writers, reader }: StencilRecipe): SurfaceCase => ({
  name: `stencil ${name}`,
  hasStencil: true,
  upstream: () => upstreamVeil(upstreamRule(reader)),
  port: (id) => basicMaterial({ id, color: VEIL, ...portRule(reader) }),
  lights: [],
  leastLit: VIEW_LIT,
  scene: {
    upstream: (material): readonly Mesh[] => {
      const { radius, widthSegments, heightSegments } = STENCIL_VIEW.ball;
      const ball = new Mesh(new SphereGeometry(radius, widthSegments, heightSegments), material);
      ball.renderOrder = writers.length;
      return [...EffArray.map(upstreamSlab)(writers), ball];
    },
    port: (material): ReturnType<NonNullable<SurfaceCase["scene"]>["port"]> => {
      const ball = createMesh(sphereGeometry(STENCIL_VIEW.ball), material);
      ball.renderOrder = writers.length;
      const scene = createSceneHandle();
      scene.add(...EffArray.map(portSlab)(writers), ball);
      return { scene, materials: {} };
    },
  },
});

/** @hime5 effect-three.pixel-match.raster-mark */
const MARK: StencilRule = { func: "always", ref: 1, pass: "replace", isHidden: true };

/** @hime5 effect-three.pixel-match.raster-count */
const COUNT: StencilRule = { func: "always", ref: 0, pass: "increment-clamp" };

/** @hime5 effect-three.pixel-match.raster-stencil-recipes */
const STENCIL_RECIPES: readonly StencilRecipe[] = [
  { name: "inside", writers: [MARK], reader: { func: "equal", ref: 1 } },
  { name: "outside", writers: [MARK], reader: { func: "not-equal", ref: 1 } },
  { name: "counted twice", writers: [COUNT, COUNT], reader: { func: "equal", ref: 2 } },
  { name: "counted at least once", writers: [COUNT, COUNT], reader: { func: "less", ref: 0 } },
  {
    name: "wrapped below zero",
    writers: [{ ...COUNT, pass: "decrement-wrap" }],
    reader: { func: "equal", ref: 255 },
  },
  {
    name: "clamped at zero",
    writers: [{ ...COUNT, pass: "decrement-clamp" }],
    reader: { func: "equal", ref: 0 },
  },
  {
    name: "inverted under a mask",
    writers: [{ ...COUNT, pass: "invert", writeMask: 15 }],
    reader: { func: "equal", ref: 255, readMask: 15 },
  },
  {
    name: "wrapped past the top",
    writers: [
      { func: "always", ref: 255, pass: "replace" },
      { ...COUNT, pass: "increment-wrap" },
    ],
    reader: { func: "greater", ref: 2 },
  },
  {
    name: "cleared where the test fails",
    writers: [MARK, { func: "equal", ref: 0, fail: "zero", pass: "replace" }],
    reader: { func: "equal", ref: 1, depthFail: "zero" },
  },
];

/** @hime5 effect-three.pixel-match.raster-filters */
const FILTERS = [
  { upstream: NearestFilter, port: "nearest" },
  { upstream: NearestMipmapNearestFilter, port: "nearest-mipmap-nearest" },
  { upstream: NearestMipmapLinearFilter, port: "nearest-mipmap-linear" },
  { upstream: LinearMipmapNearestFilter, port: "linear-mipmap-nearest" },
] as const;

/** @hime5 effect-three.pixel-match.raster-map */
const FILTER_MAP = { size: 8, repeat: 5.3 } as const;

const upstreamFilterMap = (filter: (typeof FILTERS)[number]["upstream"]): DataTexture => {
  const texture = new DataTexture(MAP_DATA, FILTER_MAP.size, FILTER_MAP.size);
  texture.repeat.set(FILTER_MAP.repeat, FILTER_MAP.repeat);
  return Object.assign(texture, {
    magFilter: LinearFilter,
    minFilter: filter,
    generateMipmaps: true,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    needsUpdate: true,
  });
};

const filterCase = ({ upstream, port }: (typeof FILTERS)[number]): SurfaceCase => ({
  name: `${port} filter`,
  upstream: () => new MeshBasicNodeMaterial({ map: upstreamFilterMap(upstream) }),
  port: (id) =>
    basicMaterial({
      id,
      map: dataTexture({
        id: `filter-${port}`,
        data: MAP_DATA,
        width: FILTER_MAP.size,
        height: FILTER_MAP.size,
        magFilter: "linear",
        minFilter: port,
        mipmaps: true,
        wrapS: "repeat",
        wrapT: "repeat",
        repeat: { x: FILTER_MAP.repeat, y: FILTER_MAP.repeat },
      }),
    }),
  lights: [],
});

/** @hime5 effect-three.pixel-match.raster-cases */
export const RASTER_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(wallCase)([
    ...CONSTANT_RECIPES,
    ...EXTREME_RECIPES,
    ...DEPTH_RECIPES,
    { name: "no color write", upstream: { colorWrite: false }, port: { colorWrite: false } },
  ]),
  ...EffArray.map(filterCase)(FILTERS),
  ...EffArray.map(stencilCase)(STENCIL_RECIPES),
];
