import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { basicMaterial, createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import {
  tslFaceDirection,
  tslFloat,
  tslFrontFacing,
  tslNegateOnBackSide,
  tslNormalGeometry,
  tslNormalLocal,
  tslPositionGeometry,
  tslPositionLocal,
  tslSelect,
  tslVec3,
  tslVec4,
  tslVertexColor,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Record as EffRecord } from "effect";
import {
  faceDirection,
  frontFacing,
  negateOnBackSide,
  normalGeometry,
  normalLocal,
  positionGeometry,
  positionLocal,
  vec3,
  vec4,
  vertexColor,
} from "three/tsl";
import { BackSide, DoubleSide, FrontSide, Mesh, MeshBasicNodeMaterial } from "three/webgpu";
import type { Node, Object3D } from "three/webgpu";

import type { SurfaceCase } from "./scenes.ts";
import { ball, copyGeometry } from "./trait-shapes.ts";

/** @hime5 effect-three.pixel-match.trait-sides */
const SIDES = { front: FrontSide, back: BackSide, double: DoubleSide } as const;

/** @hime5 effect-three.pixel-match.trait-formula */
interface TraitFormula {
  readonly name: string;
  readonly side?: keyof typeof SIDES;
  readonly upstream: () => Node;
  readonly port: () => ReturnType<typeof tslVec4>;
}

const formulaCase = ({ name, side = "front", upstream, port }: TraitFormula): SurfaceCase => ({
  name: `${name} from the ${side} side`,
  upstream: () =>
    Object.assign(new MeshBasicNodeMaterial({ side: SIDES[side] }), { colorNode: upstream() }),
  port: (id) => createMeshBasicNodeMaterial({ id, side, colorNode: port() }).toDescriptor(),
  lights: [],
});

/** @hime5 effect-three.pixel-match.trait-facings */
export const FACINGS: readonly SurfaceCase[] = EffArray.map((side: keyof typeof SIDES) =>
  formulaCase({
    name: "facing",
    side,
    upstream: () => {
      const seen = frontFacing.toFloat();
      const turned = negateOnBackSide(vec3(HALF, ONE, HALF))
        .mul(HALF)
        .add(HALF);
      return vec4(seen, faceDirection.mul(HALF).add(HALF), turned.x, ONE);
    },
    port: () => {
      const seen = tslSelect(tslFrontFacing(), tslFloat(ONE), tslFloat(ZERO));
      const turned = tslNegateOnBackSide(tslVec3(HALF, ONE, HALF))
        .mul(HALF)
        .add(HALF);
      return tslVec4(seen, tslFaceDirection().mul(HALF).add(HALF), turned.x, ONE);
    },
  }),
)(EffRecord.keys(SIDES));

/** @hime5 effect-three.pixel-match.trait-formulas */
export const FORMULAS = {
  normals: formulaCase({
    name: "raw normals",
    upstream: () => vec4(normalGeometry.xy.mul(HALF).add(HALF), normalLocal.z.abs(), ONE),
    port: () => tslVec4(tslNormalGeometry().xy.mul(HALF).add(HALF), tslNormalLocal().zz.abs(), ONE),
  }),
  positions: formulaCase({
    name: "raw positions",
    upstream: () => vec4(positionGeometry.xy.abs(), positionLocal.x.abs(), ONE),
    port: () => tslVec4(tslPositionGeometry().xy.abs(), tslPositionLocal().x.abs(), ONE),
  }),
  colors: formulaCase({
    name: "vertex color node",
    upstream: () => vertexColor().mul(ONE),
    port: () => tslVertexColor(),
  }),
} as const;

/** @hime5 effect-three.pixel-match.trait-cut */
const CUT = { base: 0.985, sway: 0.01 } as const;

export const depthCase = (): SurfaceCase => ({
  name: "depth node",
  upstream: () =>
    Object.assign(new MeshBasicNodeMaterial(), {
      colorNode: vec3(ONE, HALF, ZERO),
      depthNode: positionLocal.x.mul(CUT.sway).add(CUT.base),
    }),
  port: (id) =>
    createMeshBasicNodeMaterial({
      id,
      colorNode: tslVec3(ONE, HALF, ZERO),
      depthNode: tslPositionLocal().x.mul(CUT.sway).add(CUT.base),
    }).toDescriptor(),
  lights: [],
  scene: {
    upstream: (material): readonly Object3D[] => {
      const back = new Mesh(copyGeometry(ball()), new MeshBasicNodeMaterial());
      const front = new Mesh(copyGeometry(ball()), material);
      front.position.set(HALF, ZERO, ONE);
      return [back, front];
    },
    port: (material) => ({
      scene: sceneNode({
        id: "depths",
        children: [
          meshNode({ id: "back", geometry: ball(), materialId: "plain" }),
          meshNode({
            id: "front",
            geometry: ball(),
            materialId: material.id,
            position: { x: HALF, y: ZERO, zz: ONE },
          }),
        ],
      }),
      materials: { [material.id]: material, plain: basicMaterial({ id: "plain" }) },
    }),
  },
});
