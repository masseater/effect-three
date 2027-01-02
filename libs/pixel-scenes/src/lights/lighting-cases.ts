import { NOTHING, WHOLE } from "@effect-three/numbers";
import { createLightingModel, createNodeMaterial } from "@effect-three/shading/materials";
import {
  tslDiffuseColor,
  tslDot,
  tslFwidth,
  tslMax,
  tslNormalView,
  tslNormalViewGeometry,
  tslNormalize,
  tslPositionViewDirection,
  tslSmoothstep,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Predicate } from "effect";
import {
  diffuseColor,
  dot,
  fwidth,
  max,
  normalView,
  normalViewGeometry,
  normalize,
  positionViewDirection,
  smoothstep,
  vec3,
} from "three/tsl";
import { LightingModel, NodeMaterial, PointLightNode } from "three/webgpu";
import type { LightingModelDirectInput, Node, NodeBuilder } from "three/webgpu";

import { LAMP, SUN, ambient } from "#/materials/index.ts";
import { PORT, UPSTREAM, asVec3, nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { flash } from "./reach-cases.ts";

/** @hime5 effect-three.pixel-match.lighting-cases.sample-table */
const SAMPLE = { quarter: 0.25, half: 0.5 } as const;

/** @hime5 effect-three.pixel-match.cel-values */
const CEL = {
  edge: 0.3,
  shade: 0.35,
  glint: 0.9,
  width: 0.75,
  ambient: 0.3,
  tilt: 0.8,
  reach: 3.2,
} as const;

const upstreamLit = (facing: Node<"float">): Node<"float"> => {
  const width = fwidth(facing).mul(CEL.width);
  return smoothstep(width.negate().add(CEL.edge), width.add(CEL.edge), facing);
};

const addUpstreamSun = (input: LightingModelDirectInput, facing: Node<"float">): void => {
  const light = asVec3(input.lightColor);
  const lit = upstreamLit(facing).toVar();
  const middle = asVec3(input.lightDirection).add(positionViewDirection);
  const glint = smoothstep(CEL.glint, WHOLE, dot(normalView, normalize(middle)));
  asVec3(input.reflectedLight.directDiffuse).addAssign(
    light.mul(diffuseColor.rgb).mul(lit.add(CEL.shade)).mul(SAMPLE.quarter),
  );
  asVec3(input.reflectedLight.directSpecular).addAssign(
    light.mul(glint).mul(lit).mul(SAMPLE.quarter),
  );
};

const addUpstreamLamp = (input: LightingModelDirectInput, facing: Node<"float">): void => {
  const light = asVec3(input.lightColor).mul(diffuseColor.rgb);
  asVec3(input.reflectedLight.directDiffuse).addAssign(
    light.mul(max(facing, NOTHING)).mul(SAMPLE.quarter),
  );
};

const makeUpstreamCel = (): LightingModel =>
  Object.assign(new LightingModel(), {
    direct: (input: LightingModelDirectInput): void => {
      const facing = dot(normalView, asVec3(input.lightDirection));
      if (input.lightNode instanceof PointLightNode) {
        addUpstreamLamp(input, facing);
      } else {
        addUpstreamSun(input, facing);
      }
    },
    indirect: ({ context }: NodeBuilder): void => {
      if (Predicate.isObject(context) && Predicate.isObject(context["reflectedLight"])) {
        const irradiance = asVec3(context["irradiance"]);
        asVec3(context["reflectedLight"]["indirectDiffuse"]).addAssign(
          irradiance.mul(diffuseColor.rgb),
        );
      }
    },
  });

/** @hime5 effect-three.pixel-match.port-cel */
const PORT_CEL = createLightingModel({
  direct: ({ lightKind, lightDirection, lightColor }) => {
    const facing = tslDot(tslNormalView(), lightDirection);
    const base = lightColor.mul(tslDiffuseColor().rgb);
    if (lightKind === "point") {
      return { diffuse: base.mul(tslMax(facing, NOTHING)).mul(SAMPLE.quarter) };
    }
    const width = tslFwidth(facing).mul(CEL.width);
    const lit = tslSmoothstep(width.negate().add(CEL.edge), width.add(CEL.edge), facing).toVar();
    const middle = lightDirection.add(tslPositionViewDirection());
    const shine = tslDot(tslNormalView(), tslNormalize(middle));
    return {
      diffuse: base.mul(lit.add(CEL.shade)).mul(SAMPLE.quarter),
      specular: lightColor
        .mul(tslSmoothstep(CEL.glint, WHOLE, shine))
        .mul(lit)
        .mul(SAMPLE.quarter),
    };
  },
  indirect: ({ irradiance }) => ({ diffuse: irradiance.mul(tslDiffuseColor().rgb) }),
});

const tiltedUpstream = (): Node<"vec3"> => {
  const shift = UPSTREAM.uv.sub(SAMPLE.half).mul(CEL.tilt);
  return normalize(normalViewGeometry.add(vec3(shift, NOTHING)));
};

const tiltedPort = (): ReturnType<typeof tslVec3> => {
  const shift = PORT.uv.sub(SAMPLE.half).mul(CEL.tilt);
  const tilted = tslNormalViewGeometry().add(tslVec3(shift, NOTHING));
  return tslVec3(tslNormalize(tilted));
};

const celCase = (name: string, isTilted: boolean, lamp = LAMP): SurfaceCase => ({
  name,
  upstream: (): NodeMaterial => {
    const material = Object.assign(new NodeMaterial(), {
      lights: true,
      setupLightingModel: makeUpstreamCel,
    });
    material.colorNode = UPSTREAM.unit;
    if (isTilted) {
      material.normalNode = tiltedUpstream();
    }
    return material;
  },
  port: (id): ReturnType<SurfaceCase["port"]> => {
    const material = createNodeMaterial({ id, colorNode: PORT.unit, lightingModel: PORT_CEL });
    if (isTilted) {
      material.normalNode = tiltedPort();
    }
    return material.toDescriptor();
  },
  lights: [SUN, lamp, ambient(CEL.ambient)],
});

/** @hime5 effect-three.pixel-match.lighting-cases */
export const LIGHTING_CASES: readonly SurfaceCase[] = [
  celCase("custom lighting model", false),
  celCase("custom lighting model with a normal node", true),
  celCase("custom lighting model with a lamp cut off at its reach", false, flash(CEL.reach)),
  nodeSurface({
    name: "positionViewDirection",
    upstream: positionViewDirection,
    port: tslPositionViewDirection(),
  }),
];
