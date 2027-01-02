import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import {
  textureLevelNode,
  tslFloat,
  tslLtcEvaluate,
  tslLtcUv,
  tslMat3,
  tslVec2,
  tslVec3,
} from "@effect-three/tsl/tsl";

import { local } from "#/renderer/surface-nodes/index.ts";
import type { NodeInput, SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { DIELECTRIC_F0 } from "./physical-surface.ts";
import type { PhysicalSurface } from "./physical-surface.ts";
import { shadedNormal, worldPosition } from "./shading-surface.ts";
import type { AreaLight } from "./shading-surface.ts";

/** @hime5 effect-three.renderer.shading-area.facet */
interface AreaFacet {
  readonly normal: SurfaceNode;
  readonly rough: SurfaceNode;
  readonly specular: SurfaceNode;
  readonly specularF90: NodeInput;
}

const readTable = (coord: SurfaceNode, row: number): SurfaceNode => {
  const place = tslVec2(coord.x, coord.y.add(row).mul(MIDPOINT));
  return local(textureLevelNode("uAreaTable", place, tslFloat(NOTHING)));
};

const evaluateFacet = (
  { state }: PhysicalSurface,
  light: AreaLight,
  { normal, inverse }: Readonly<{ normal: SurfaceNode; inverse: ReturnType<typeof tslMat3> }>,
): SurfaceNode =>
  tslLtcEvaluate({
    normal,
    viewDir: state.viewDir,
    position: worldPosition(),
    inverse,
    corners: light.corners,
  }).mul(light.color);

const areaSpecular = (
  surface: PhysicalSurface,
  light: AreaLight,
  { normal, rough, specular, specularF90 }: AreaFacet,
): SurfaceNode => {
  const coord = local(tslLtcUv(normal, surface.state.viewDir, rough));
  const shape = readTable(coord, NOTHING);
  const weight = readTable(coord, WHOLE);
  const inverse = tslMat3(
    tslVec3(shape.x, NOTHING, shape.y),
    tslVec3(NOTHING, WHOLE, NOTHING),
    tslVec3(shape.zz, NOTHING, shape.ww),
  );
  const grazing = tslVec3(specularF90).sub(specular).mul(weight.y);
  const fresnel = local(specular.mul(weight.x).add(grazing));
  return evaluateFacet(surface, light, { normal, inverse }).mul(fresnel);
};

export const addAreaLight = (surface: PhysicalSurface, light: AreaLight): void => {
  const { state, base, coat, features } = surface;
  const normal = shadedNormal();
  const facet = { normal, rough: state.rough, specular: base.specBlend, specularF90: base.specF90 };
  state.directSpecular.addAssign(areaSpecular(surface, light, facet));
  const spread = evaluateFacet(surface, light, { normal, inverse: tslMat3() });
  state.directDiffuse.addAssign(spread.mul(base.diffuseColor));
  if (features.clearcoat) {
    const lacquer = { specular: tslVec3(DIELECTRIC_F0), specularF90: 1 };
    const sheet = { normal: coat.normal, rough: state.coatRough, ...lacquer };
    coat.light.addAssign(areaSpecular(surface, light, sheet));
  }
};
