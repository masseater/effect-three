import { NOTHING, TWICE, VEC2_SIZE, VEC3_SIZE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import {
  createBufferGeometryHandle,
  createInstancedBufferGeometry,
  createInstancedInterleavedBuffer,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
  createBufferAttribute,
  createFloat16BufferAttribute,
  sphereGeometry,
} from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import {
  tslAttribute,
  tslNormalView,
  tslPositionGeometry,
  tslUv,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, pipe } from "effect";
import { attribute, normalView, positionGeometry, uv, vec3 } from "three/tsl";
import {
  BufferAttribute,
  Float16BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  SphereGeometry,
} from "three/webgpu";
import type { BufferGeometry } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.vertex-ball */
const BALL = { radius: 1, widthSegments: 32, heightSegments: 16 } as const;

/** @hime5 effect-three.pixel-match.vertex-plan */
const PLAN = {
  middle: 0.5,
  spread: 37,
  prime: 251,
  byteHalf: 128,
  shortSpread: 1117,
  shortPrime: 65_521,
  shortHalf: 32_768,
  signedByte: 127,
  signedShort: 32_767,
  farDepth: 0.3,
  woven: 9,
  uvStart: 6,
  skipped: 600,
  shrink: 0.35,
  drawn: 4,
  shared: 2,
  leastLit: 800,
} as const;

type PortGeometry = ReturnType<typeof createBufferGeometryHandle>;

type PlacedScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

type Look = Pick<SurfaceCase, "upstream" | "port">;

/** @hime5 effect-three.pixel-match.vertex-recipe */
export interface VertexRecipe {
  readonly name: string;
  readonly look: Look;
  readonly upstream: () => BufferGeometry;
  readonly port: () => PortGeometry;
}

/** @hime5 effect-three.pixel-match.vertex-mark-look */
const MARK_LOOK: Look = {
  upstream: () => {
    const material = new MeshBasicNodeMaterial();
    const mark = attribute<"vec3">("mark", "vec3");
    material.colorNode = vec3(mark).mul(PLAN.middle).add(PLAN.middle);
    return material;
  },
  port: (id) =>
    createNodeMaterial({
      id,
      colorNode: tslVec3(tslAttribute("mark", "vec3")).mul(PLAN.middle).add(PLAN.middle),
    }).toDescriptor(),
};

/** @hime5 effect-three.pixel-match.vertex-facing-look */
export const FACING_LOOK: Look = {
  upstream: () => {
    const material = new MeshBasicNodeMaterial();
    material.colorNode = normalView.mul(PLAN.middle).add(PLAN.middle);
    return material;
  },
  port: (id) =>
    createNodeMaterial({
      id,
      colorNode: tslNormalView().mul(PLAN.middle).add(PLAN.middle),
    }).toDescriptor(),
};

/** @hime5 effect-three.pixel-match.vertex-sheet-look */
export const SHEET_LOOK: Look = {
  upstream: () => {
    const material = new MeshBasicNodeMaterial();
    material.colorNode = vec3(uv(), PLAN.farDepth);
    return material;
  },
  port: (id) =>
    createNodeMaterial({ id, colorNode: tslVec3(tslUv(), PLAN.farDepth) }).toDescriptor(),
};

export const vertexCase = (recipe: VertexRecipe): SurfaceCase => ({
  name: recipe.name,
  ...recipe.look,
  lights: [],
  leastLit: PLAN.leastLit,
  scene: {
    upstream: (material) => [
      Object.assign(new Mesh(recipe.upstream(), material), { frustumCulled: false }),
    ],
    port: (material): PlacedScene => {
      const scene = createSceneHandle();
      scene.add(createMesh(recipe.port(), material, { frustumCulled: false }));
      return { scene, materials: {} };
    },
  },
});

export const upstreamBall = (): SphereGeometry =>
  new SphereGeometry(BALL.radius, BALL.widthSegments, BALL.heightSegments);

export const portBall = (): PortGeometry => createBufferGeometryHandle(sphereGeometry(BALL));

/** @hime5 effect-three.pixel-match.vertex-count */
const VERTEX_COUNT = upstreamBall().getAttribute("position").count;

/** @hime5 effect-three.pixel-match.ball-part */
type BallPart = "normal" | "position" | "uv";

const ballPart = (part: BallPart): Float32Array =>
  Float32Array.from(upstreamBall().getAttribute(part).array);

const bytesFrom =
  (shift: number): ((at: number) => number) =>
  (at) =>
    ((at * PLAN.spread) % PLAN.prime) - shift;

const shortsFrom =
  (shift: number): ((at: number) => number) =>
  (at) =>
    ((at * PLAN.shortSpread) % PLAN.shortPrime) - shift;

const filled = (itemSize: number, value: (at: number) => number): readonly number[] =>
  EffArray.makeBy(VERTEX_COUNT * itemSize, value);

const toShare = (value: number): number => value / PLAN.prime;

const shares = (itemSize: number): Float32Array => {
  const bytes = filled(itemSize, bytesFrom(NOTHING));
  return Float32Array.from(EffArray.map(toShare)(bytes));
};

const onOff = (at: number): number => (at * PLAN.spread) % TWICE;

type ThreeArray = ConstructorParameters<typeof BufferAttribute>[0];

/** @hime5 effect-three.pixel-match.vertex-mark-recipe */
interface MarkRecipe {
  readonly name: string;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly values: () => ThreeArray;
}

const markCase = ({ name, itemSize, normalized, values }: MarkRecipe): SurfaceCase =>
  vertexCase({
    name,
    look: MARK_LOOK,
    upstream: () =>
      upstreamBall().setAttribute("mark", new BufferAttribute(values(), itemSize, normalized)),
    port: () =>
      portBall().setAttribute("mark", createBufferAttribute(values(), itemSize, { normalized })),
  });

/** @hime5 effect-three.pixel-match.vertex-mark-recipes */
const MARK_RECIPES: readonly MarkRecipe[] = [
  {
    name: "four signed bytes per vertex",
    itemSize: 4,
    normalized: true,
    values: () => Int8Array.from(filled(VEC4_SIZE, bytesFrom(PLAN.byteHalf))),
  },
  {
    name: "three signed bytes per vertex",
    itemSize: 3,
    normalized: true,
    values: () => Int8Array.from(filled(VEC3_SIZE, bytesFrom(PLAN.byteHalf))),
  },
  {
    name: "three bytes per vertex",
    itemSize: 3,
    normalized: true,
    values: () => Uint8Array.from(filled(VEC3_SIZE, bytesFrom(NOTHING))),
  },
  {
    name: "two signed shorts per vertex",
    itemSize: 2,
    normalized: true,
    values: () => Int16Array.from(filled(VEC2_SIZE, shortsFrom(PLAN.shortHalf))),
  },
  {
    name: "three shorts per vertex",
    itemSize: 3,
    normalized: true,
    values: () => Uint16Array.from(filled(VEC3_SIZE, shortsFrom(NOTHING))),
  },
  {
    name: "one fraction per vertex",
    itemSize: 1,
    normalized: false,
    values: () => shares(WHOLE),
  },
  {
    name: "two fractions per vertex",
    itemSize: 2,
    normalized: false,
    values: () => shares(VEC2_SIZE),
  },
  {
    name: "two whole shorts per vertex",
    itemSize: 2,
    normalized: false,
    values: () => Int16Array.from(filled(VEC2_SIZE, onOff)),
  },
  {
    name: "three whole bytes per vertex",
    itemSize: 3,
    normalized: false,
    values: () => Uint8Array.from(filled(VEC3_SIZE, onOff)),
  },
  {
    name: "one whole word per vertex",
    itemSize: 1,
    normalized: false,
    values: () => Uint32Array.from(filled(WHOLE, onOff)),
  },
];

const compress = (part: BallPart, most: number): readonly number[] =>
  EffArray.map([...ballPart(part)], (value) => Math.round(value * most));

const shortPositions = (): Int16Array => Int16Array.from(compress("position", PLAN.signedShort));

const byteNormals = (): Int8Array => Int8Array.from(compress("normal", PLAN.signedByte));

/** @hime5 effect-three.pixel-match.vertex-compressed */
const COMPRESSED_CASE: SurfaceCase = vertexCase({
  name: "ball of whole numbers",
  look: FACING_LOOK,
  upstream: () =>
    upstreamBall()
      .setAttribute("position", new BufferAttribute(shortPositions(), VEC3_SIZE, true))
      .setAttribute("normal", new BufferAttribute(byteNormals(), VEC3_SIZE, true)),
  port: () =>
    portBall()
      .setAttribute(
        "position",
        createBufferAttribute(shortPositions(), VEC3_SIZE, {
          normalized: true,
        }),
      )
      .setAttribute(
        "normal",
        createBufferAttribute(byteNormals(), VEC3_SIZE, {
          normalized: true,
        }),
      ),
});

const widened = (part: BallPart, size: number): Float32Array => {
  const rows = EffArray.chunksOf([...ballPart(part)], size);
  return Float32Array.from(
    pipe(
      rows,
      EffArray.flatMap((values) => [...values, PLAN.middle]),
    ),
  );
};

/** @hime5 effect-three.pixel-match.vertex-wide */
const WIDE_CASE: SurfaceCase = vertexCase({
  name: "vertex data with spare components",
  look: SHEET_LOOK,
  upstream: () =>
    upstreamBall()
      .setAttribute("position", new BufferAttribute(widened("position", VEC3_SIZE), VEC4_SIZE))
      .setAttribute("uv", new BufferAttribute(widened("uv", VEC2_SIZE), VEC3_SIZE)),
  port: () =>
    portBall()
      .setAttribute("position", createBufferAttribute(widened("position", VEC3_SIZE), VEC4_SIZE))
      .setAttribute("uv", createBufferAttribute(widened("uv", VEC2_SIZE), VEC3_SIZE)),
});

const woven = (): Float32Array => {
  const values = new Float32Array(VERTEX_COUNT * PLAN.woven);
  const parts = [
    { from: ballPart("position"), size: VEC3_SIZE, at: NOTHING },
    { from: ballPart("normal"), size: VEC3_SIZE, at: VEC3_SIZE },
    { from: ballPart("uv"), size: VEC2_SIZE, at: PLAN.uvStart },
  ];
  for (const { from, size, at } of parts) {
    for (const [index, value] of from.entries()) {
      values[Math.floor(index / size) * PLAN.woven + at + (index % size)] = value;
    }
  }
  return values;
};

const wovenCase = (name: string, look: Look): SurfaceCase =>
  vertexCase({
    name,
    look,
    upstream: () => {
      const data = new InterleavedBuffer(woven(), PLAN.woven);
      return upstreamBall()
        .setAttribute("position", new InterleavedBufferAttribute(data, VEC3_SIZE, NOTHING))
        .setAttribute("normal", new InterleavedBufferAttribute(data, VEC3_SIZE, VEC3_SIZE))
        .setAttribute("uv", new InterleavedBufferAttribute(data, VEC2_SIZE, PLAN.uvStart));
    },
    port: () => {
      const data = createInterleavedBuffer(woven(), PLAN.woven);
      return portBall()
        .setAttribute("position", createInterleavedBufferAttribute(data, VEC3_SIZE, { offset: 0 }))
        .setAttribute("normal", createInterleavedBufferAttribute(data, VEC3_SIZE, { offset: 3 }))
        .setAttribute("uv", createInterleavedBufferAttribute(data, VEC2_SIZE, { offset: 6 }));
    },
  });

/** @hime5 effect-three.pixel-match.vertex-places */
const PLACES = {
  first: { x: -0.7, y: -0.6, zz: 0.1, red: 0.9, green: 0.2, blue: -0.4 },
  second: { x: 0.6, y: -0.5, zz: -0.2, red: -0.3, green: 0.8, blue: 0.1 },
  third: { x: -0.5, y: 0.7, zz: 0.3, red: 0.1, green: -0.6, blue: 0.9 },
  fourth: { x: 0.7, y: 0.5, zz: 0, red: 0.5, green: 0.5, blue: -0.9 },
} as const;

const placed = (): Float32Array =>
  Float32Array.from(
    EffArray.flatMap(
      [PLACES.first, PLACES.second, PLACES.third, PLACES.fourth],
      ({ x, y, zz, red, green, blue }) => [x, y, zz, red, green, blue],
    ),
  );

/** @hime5 effect-three.pixel-match.vertex-placed-look */
const PLACED_LOOK: Look = {
  upstream: () => {
    const material = new MeshBasicNodeMaterial();
    const place = attribute<"vec3">("place", "vec3");
    const mark = attribute<"vec3">("mark", "vec3");
    material.positionNode = positionGeometry.mul(PLAN.shrink).add(place);
    material.colorNode = mark.mul(PLAN.middle).add(PLAN.middle);
    return material;
  },
  port: (id) =>
    createNodeMaterial({
      id,
      positionNode: tslPositionGeometry().mul(PLAN.shrink).add(tslAttribute("place", "vec3")),
      colorNode: tslVec3(tslAttribute("mark", "vec3")).mul(PLAN.middle).add(PLAN.middle),
    }).toDescriptor(),
};

const sharedCase = (name: string, meshPerAttribute: number): SurfaceCase =>
  vertexCase({
    name,
    look: PLACED_LOOK,
    upstream: () => {
      const data = new InstancedInterleavedBuffer(placed(), PLAN.uvStart, meshPerAttribute);
      const geometry = new InstancedBufferGeometry();
      const ball = upstreamBall();
      geometry.setAttribute("position", ball.getAttribute("position")).setIndex(ball.index);
      geometry
        .setAttribute("place", new InterleavedBufferAttribute(data, VEC3_SIZE, NOTHING))
        .setAttribute("mark", new InterleavedBufferAttribute(data, VEC3_SIZE, VEC3_SIZE));
      geometry.instanceCount = PLAN.drawn;
      return geometry;
    },
    port: () => {
      const data = createInstancedInterleavedBuffer(placed(), PLAN.uvStart, meshPerAttribute);
      const ball = portBall();
      const geometry = createInstancedBufferGeometry({
        attributes: {
          position:
            ball.attributes["position"] ??
            createBufferAttribute(new Float32Array(NOTHING), VEC3_SIZE),
        },
        index: ball.index,
        instanceCount: PLAN.drawn,
      });
      geometry
        .setAttribute("place", createInterleavedBufferAttribute(data, VEC3_SIZE, { offset: 0 }))
        .setAttribute("mark", createInterleavedBufferAttribute(data, VEC3_SIZE, { offset: 3 }));
      return geometry;
    },
  });

const halfFloatCase = (itemSize: number): SurfaceCase =>
  vertexCase({
    name: `half floats per vertex in groups of ${String(itemSize)}`,
    look: MARK_LOOK,
    upstream: () =>
      upstreamBall().setAttribute(
        "mark",
        new Float16BufferAttribute([...shares(itemSize)], itemSize),
      ),
    port: () =>
      portBall().setAttribute("mark", createFloat16BufferAttribute(shares(itemSize), itemSize)),
  });

/** @hime5 effect-three.pixel-match.vertex-partial */
const PARTIAL_CASES: readonly SurfaceCase[] = [
  vertexCase({
    name: "ball without normals",
    look: FACING_LOOK,
    upstream: () => upstreamBall().deleteAttribute("normal"),
    port: () => portBall().deleteAttribute("normal"),
  }),
  vertexCase({
    name: "ball drawn from a later corner",
    look: FACING_LOOK,
    upstream: () => {
      const geometry = upstreamBall();
      geometry.setDrawRange(PLAN.skipped, Number.POSITIVE_INFINITY);
      return geometry;
    },
    port: () => portBall().setDrawRange(PLAN.skipped, Number.POSITIVE_INFINITY),
  }),
];

/** @hime5 effect-three.pixel-match.vertex-cases */
export const VERTEX_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(markCase)(MARK_RECIPES),
  COMPRESSED_CASE,
  WIDE_CASE,
  wovenCase("woven vertex directions", FACING_LOOK),
  wovenCase("woven vertex sheet", SHEET_LOOK),
  sharedCase("woven instance data", PLAN.drawn / PLAN.drawn),
  sharedCase("instance data shared by two", PLAN.shared),
  ...PARTIAL_CASES,
  halfFloatCase(VEC2_SIZE),
  halfFloatCase(VEC3_SIZE),
  halfFloatCase(VEC4_SIZE),
];
