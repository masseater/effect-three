import { mat4Compose } from "@effect-three/math/math";
import { NOTHING, STEP } from "@effect-three/numbers";
import {
  bufferAttribute,
  computeTangents,
  sphereGeometry,
  torusGeometry,
} from "@effect-three/spatial/geometry";
import {
  createInstancedMeshHandle,
  createSceneHandle,
  instancedMeshNode,
  meshNode,
  sceneNode,
} from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Mesh } from "three/webgpu";
import type { Material, Object3D } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.trait-shapes.sample-table */
const SAMPLE = { half: 0.5, n3: 3 } as const;

/** @hime5 effect-three.pixel-match.trait-least-lit */
const LEAST_LIT = 1000;

type PortMaterial = ReturnType<SurfaceCase["port"]>;

type PortGeometry = ReturnType<typeof sphereGeometry>;

type PortScene = ReturnType<NonNullable<SurfaceCase["scene"]>["port"]>;

type PortNode = ReturnType<typeof meshNode>;

/** @hime5 effect-three.pixel-match.trait-shape */
interface TraitShape {
  readonly upstream: (material: Material) => readonly Object3D[];
  readonly port: (material: PortMaterial) => readonly PortNode[];
}

export const shaped = (base: SurfaceCase, name: string, shape: TraitShape): SurfaceCase => ({
  ...base,
  leastLit: LEAST_LIT,
  name: `${base.name} on ${name}`,
  scene: {
    upstream: shape.upstream,
    port: (material) => ({
      scene: sceneNode({ id: name, children: shape.port(material) }),
      materials: { [material.id]: material },
    }),
  },
});

/** @hime5 effect-three.pixel-match.trait-ball */
const BALL = { radius: 1, width: 24, height: 16 } as const;

/** @hime5 effect-three.pixel-match.trait-waves */
const WAVES = { red: 2.1, green: 3.7, blue: 5.3, alpha: 1.3 } as const;

const pipeTake = (rates: readonly number[], size: number): readonly number[] =>
  rates.slice(NOTHING, size);

type ColorSize = Parameters<typeof bufferAttribute>[1];

const waveColors = (count: number, size: ColorSize): Float32Array => {
  const rates = pipeTake(EffRecord.values(WAVES), size);
  const at = (index: number): readonly number[] =>
    EffArray.map((rate: number) => SAMPLE.half + SAMPLE.half * Math.sin(index * rate))(rates);
  return new Float32Array(EffArray.makeBy(count, at).flat());
};

export const ball = (): PortGeometry =>
  sphereGeometry({ radius: BALL.radius, widthSegments: BALL.width, heightSegments: BALL.height });

export const painted = (size: ColorSize): PortGeometry => {
  const geometry = ball();
  const count = (BALL.width + STEP) * (BALL.height + STEP);
  const color = bufferAttribute(waveColors(count, size), size);
  return { ...geometry, attributes: { ...geometry.attributes, color } };
};

export const copyGeometry = ({
  attributes,
  extraAttributes = {},
  index,
}: PortGeometry): BufferGeometry => {
  const copy = new BufferGeometry();
  for (const [name, { array, itemSize }] of EffRecord.toEntries({
    ...attributes,
    ...extraAttributes,
  })) {
    copy.setAttribute(name, new BufferAttribute(Float32Array.from(array), itemSize));
  }
  if (Option.isSome(index)) {
    copy.setIndex([...index.value.array]);
  }
  return copy;
};

/** @hime5 effect-three.pixel-match.trait-upright */
const UPRIGHT = { x: 1, y: 1, zz: 1 } as const;

export const meshShape = (
  build: () => PortGeometry,
  scale: Readonly<{ x: number; y: number; zz: number }> = UPRIGHT,
): TraitShape => ({
  upstream: (material): readonly Object3D[] => {
    const mesh = new Mesh(copyGeometry(build()), material);
    mesh.scale.set(scale.x, scale.y, scale.zz);
    return [mesh];
  },
  port: ({ id }) => [meshNode({ id: "trait", geometry: build(), materialId: id, scale })],
});

/** @hime5 effect-three.pixel-match.trait-poses */
const POSES = {
  left: { position: { x: -0.7, y: 0.1, zz: 0 }, scale: { x: 0.3, y: 0.8, zz: 0.4 } },
  right: { position: { x: 0.7, y: -0.1, zz: 0 }, scale: { x: -0.6, y: 0.2, zz: 0.5 } },
  front: { position: { x: 0, y: 0, zz: 0.9 }, scale: { x: 0.2, y: 0.4, zz: 0.1 } },
} as const;

/** @hime5 effect-three.pixel-match.trait-lean */
const LEAN = { x: 0.2, y: 0.1, zz: 0.3, ww: 0.9273618495495703 } as const;

const poseMatrices = (): readonly ReturnType<typeof mat4Compose>[] =>
  EffArray.map(({ position, scale }: (typeof POSES)[keyof typeof POSES]) =>
    mat4Compose(position, LEAN, scale),
  )(EffRecord.values(POSES));

/** @hime5 effect-three.pixel-match.trait-tints */
const TINTS = {
  first: { red: 0.9, green: 0.2, blue: 0.1 },
  second: { red: 0.1, green: 0.8, blue: 0.3 },
  third: { red: 0.3, green: 0.4, blue: 1 },
} as const;

const upstreamCrowd =
  (build: () => PortGeometry, isTinted: boolean): TraitShape["upstream"] =>
  (material): readonly Object3D[] => {
    const matrices = poseMatrices();
    const mesh = new InstancedMesh(copyGeometry(build()), material, matrices.length);
    for (const [index, matrix] of matrices.entries()) {
      mesh.setMatrixAt(index, new Matrix4().fromArray([...matrix]));
    }
    if (isTinted) {
      for (const [index, tint] of EffRecord.values(TINTS).entries()) {
        mesh.setColorAt(index, new Color(tint.red, tint.green, tint.blue));
      }
    }
    return [mesh];
  };

const tintData = (): Float32Array =>
  new Float32Array(
    EffArray.flatMap(({ red, green, blue }: (typeof TINTS)[keyof typeof TINTS]) => [
      red,
      green,
      blue,
    ])(EffRecord.values(TINTS)),
  );

export const crowd = (build: () => PortGeometry): TraitShape => ({
  upstream: upstreamCrowd(build, false),
  port: ({ id }) => [
    instancedMeshNode({
      id: "crowd",
      geometry: build(),
      materialId: id,
      instanceMatrices: poseMatrices(),
    }),
  ],
});

export const tintedCrowd = (build: () => PortGeometry): TraitShape => ({
  upstream: upstreamCrowd(build, true),
  port: ({ id }) => [
    instancedMeshNode({
      id: "crowd",
      geometry: build(),
      materialId: id,
      instanceMatrices: poseMatrices(),
      instanceColor: bufferAttribute(tintData(), SAMPLE.n3),
    }),
  ],
});

export const movingCrowd = (base: SurfaceCase, build: () => PortGeometry): SurfaceCase => ({
  ...base,
  leastLit: LEAST_LIT,
  name: `${base.name} on a movable tinted crowd`,
  scene: {
    upstream: upstreamCrowd(build, true),
    port: (material): PortScene => {
      const scene = createSceneHandle();
      const mesh = createInstancedMeshHandle(build(), material, EffRecord.values(POSES).length);
      for (const [index, matrix] of poseMatrices().entries()) {
        mesh.setMatrixAt(index, matrix);
      }
      for (const [index, tint] of EffRecord.values(TINTS).entries()) {
        mesh.setColorAt(index, tint);
      }
      scene.add(mesh);
      return { scene, materials: {} };
    },
  },
});

/** @hime5 effect-three.pixel-match.trait-ring */
const RING = { radius: 0.8, tube: 0.35, radial: 12, tubular: 24 } as const;

export const combed = (): PortGeometry => computeTangents(torusGeometry(RING));
