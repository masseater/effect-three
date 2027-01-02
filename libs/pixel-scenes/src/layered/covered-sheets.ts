import { plane, vec3 } from "@effect-three/math/math";
import { NOTHING } from "@effect-three/numbers";
import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { planeGeometry } from "@effect-three/spatial/geometry";
import { createClippingGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import type { tslShapeCircle } from "@effect-three/tsl/tsl";
import { Array as EffArray, Predicate } from "effect";
import type { Effect } from "effect";
import {
  ClippingGroup,
  Mesh,
  MeshBasicNodeMaterial,
  Plane,
  PlaneGeometry,
  Scene,
  Vector3,
} from "three/webgpu";
import type { Node } from "three/webgpu";

import { viewCenter } from "#/classic-painter.ts";

import { PORT_VIEW, VIEW } from "./clear-steps.ts";
import type { ClearedStep } from "./clear-steps.ts";

/** @hime5 effect-three.pixel-match.sheet-tint */
const SHEET_TINT = { red: 0.9, green: 0.5, blue: 0.1 } as const;

/** @hime5 effect-three.pixel-match.smoothed-sheet-size */
const SHEET_SIZE = 2;

/** @hime5 effect-three.pixel-match.smoothed-cut */
interface SheetCut {
  readonly x: number;
  readonly y: number;
  readonly constant: number;
}

/** @hime5 effect-three.pixel-match.covered-sheet */
export interface CoveredSheet {
  readonly id: string;
  readonly alphaTest?: number;
  readonly alphaToCoverage?: boolean;
  readonly upstream?: Node;
  readonly port?: ReturnType<typeof tslShapeCircle>;
  readonly cuts?: readonly SheetCut[];
  readonly clipIntersection?: boolean;
}

const upstreamSheet = ({
  alphaTest = NOTHING,
  alphaToCoverage = true,
  upstream,
  cuts = [],
  clipIntersection = false,
}: CoveredSheet): ClippingGroup => {
  const material = new MeshBasicNodeMaterial({ alphaTest, alphaToCoverage });
  material.color.setRGB(SHEET_TINT.red, SHEET_TINT.green, SHEET_TINT.blue);
  Object.assign(material, { opacityNode: upstream ?? material.opacityNode });
  const group = Object.assign(new ClippingGroup(), { clipIntersection });
  group.clippingPlanes = EffArray.map(
    ({ x: nx, y: ny, constant }: SheetCut) => new Plane(new Vector3(nx, ny), constant),
  )(cuts);
  group.add(new Mesh(new PlaneGeometry(SHEET_SIZE, SHEET_SIZE), material));
  return group;
};

const portOpacity = ({
  port,
}: CoveredSheet): Readonly<{ opacityNode?: NonNullable<CoveredSheet["port"]> }> => {
  if (Predicate.isUndefined(port)) {
    return {};
  }
  return { opacityNode: port };
};

const portSheet = (sheet: CoveredSheet): ReturnType<typeof createClippingGroup> => {
  const {
    id,
    alphaTest = NOTHING,
    alphaToCoverage = true,
    cuts = [],
    clipIntersection = false,
  } = sheet;
  const skin = createMeshBasicNodeMaterial({
    id,
    color: SHEET_TINT,
    alphaTest,
    alphaToCoverage,
    ...portOpacity(sheet),
  });
  const group = createClippingGroup({
    clipIntersection,
    clippingPlanes: EffArray.map(({ x: nx, y: ny, constant }: SheetCut) =>
      plane(vec3(nx, ny), constant),
    )(cuts),
  });
  group.add(createMesh(planeGeometry({ width: SHEET_SIZE, height: SHEET_SIZE }), skin));
  return group;
};

export const covered = (sheet: CoveredSheet): ClearedStep => ({
  upstream: (renderer): void => {
    const scene = new Scene();
    scene.add(upstreamSheet(sheet));
    renderer.render(scene, viewCenter(VIEW));
  },
  port: (renderer): Effect.Effect<unknown> => {
    const scene = createSceneHandle();
    scene.add(portSheet(sheet));
    return renderer.renderScene({ scene, camera: PORT_VIEW, materials: {} });
  },
});
