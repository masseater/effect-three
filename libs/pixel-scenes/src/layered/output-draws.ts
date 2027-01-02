import { NOTHING, WHOLE } from "@effect-three/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import type { createRenderTarget } from "@effect-three/renderer/renderer";
import { createMeshStandardNodeMaterial } from "@effect-three/shading/materials";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import type { tslMrt } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option, Record as EffRecord, pipe } from "effect";
import { BoxGeometry, Color, Mesh, MeshStandardNodeMaterial, Scene } from "three/webgpu";
import type { MRTNode, RenderTarget, WebGPURenderer } from "three/webgpu";

import { viewCenter } from "#/classic-painter.ts";

import { PORT_VIEW, VIEW } from "./clear-steps.ts";

type PortOutputs = ReturnType<typeof tslMrt>;

/** @hime5 effect-three.pixel-match.outputs-of-material */
export interface SkinOutputs {
  readonly upstream: () => MRTNode | null;
  readonly port: () => PortOutputs | null;
}

/** @hime5 effect-three.pixel-match.output-recipe */
export interface OutputRecipe {
  readonly name: string;
  readonly names: readonly string[];
  readonly samples?: number;
  readonly drawn: SkinOutputs;
  readonly skin: SkinOutputs;
}

/** @hime5 effect-three.pixel-match.output-screen */
const SCREEN = Option.getOrNull(Option.none());

/** @hime5 effect-three.pixel-match.output-boxes */
const BOXES = [
  { size: 1.3, color: { red: 0.9, green: 0.5, blue: 0.1 } },
  { size: 0.9, color: { red: 0.1, green: 0.3, blue: 0.9 } },
] as const;

/** @hime5 effect-three.pixel-match.output-opacity */
export const OPACITY = 0.6;

/** @hime5 effect-three.pixel-match.output-wash */
export const WASH = { red: 0.2, green: 0.45, blue: 0.3, alpha: 0.5 } as const;

const upstreamScene = ({ skin }: OutputRecipe): Scene => {
  const scene = new Scene();
  for (const { size, color } of BOXES) {
    const material = new MeshStandardNodeMaterial({
      color: new Color(color.red, color.green, color.blue),
      emissive: new Color(color.red, color.green, color.blue),
      transparent: true,
      depthWrite: false,
      opacity: OPACITY,
    });
    Object.assign(material, { mrtNode: skin.upstream() });
    scene.add(new Mesh(new BoxGeometry(size, size, size), material));
  }
  return scene;
};

export const drawUpstream =
  (target: RenderTarget, recipe: OutputRecipe) =>
  (renderer: WebGPURenderer): void => {
    renderer.setRenderTarget(target);
    renderer.setMRT(recipe.drawn.upstream());
    renderer.setClearColor(new Color(WASH.red, WASH.green, WASH.blue), WHOLE);
    renderer.render(upstreamScene(recipe), viewCenter(VIEW));
    renderer.setClearColor(new Color(NOTHING, NOTHING, NOTHING), WHOLE);
    renderer.setMRT(SCREEN);
    renderer.setRenderTarget(SCREEN);
  };

const portScene = ({
  name,
  skin,
}: OutputRecipe): Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0] => {
  const skins = EffArray.map(({ size, color }: (typeof BOXES)[number]) => {
    const id = `${name} ${String(size)}`;
    const material = createMeshStandardNodeMaterial({
      id,
      color,
      emissive: color,
      transparent: true,
      depthWrite: false,
      opacity: OPACITY,
    });
    const given = Option.fromNullOr(skin.port());
    Object.assign(material, { mrtNode: Option.getOrUndefined(given) });
    return { id, material, geometry: boxGeometry({ width: size, height: size, depth: size }) };
  })(BOXES);
  return {
    scene: sceneNode({
      id: "root",
      children: pipe(
        skins,
        EffArray.map(({ id, geometry }) => meshNode({ id, materialId: id, geometry })),
      ),
    }),
    camera: PORT_VIEW,
    materials: pipe(
      skins,
      EffArray.map(({ id, material }) => [id, material] as const),
      EffRecord.fromEntries,
    ),
  };
};

export const drawPort = Effect.fn(function* drawPort(
  target: ReturnType<typeof createRenderTarget>,
  recipe: OutputRecipe,
) {
  const renderer = yield* GpuRenderer;
  yield* renderer.setRenderTarget(target);
  yield* renderer.setMrt(recipe.drawn.port());
  yield* renderer.setClearColor(WASH);
  yield* renderer.renderScene(portScene(recipe));
  yield* renderer.setClearColor({ red: NOTHING, green: NOTHING, blue: NOTHING });
  yield* renderer.setMrt(SCREEN);
  yield* renderer.setRenderTarget(SCREEN);
});

/** @hime5 effect-three.pixel-match.output-unset */
export const UNSET: SkinOutputs = {
  upstream: () => SCREEN,
  port: () => SCREEN,
};
