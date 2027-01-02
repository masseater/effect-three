import { NOTHING } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { createCanvasTexture, createHtmlTexture } from "@effect-three/shading/textures";
import { Effect, Option } from "effect";
import { texture, uv } from "three/tsl";
import {
  CanvasTexture,
  FloatType,
  HTMLTexture,
  LinearSRGBColorSpace,
  MeshBasicNodeMaterial,
  QuadMesh,
  RenderTarget,
  SRGBColorSpace,
  WebGPURenderer,
} from "three/webgpu";

import { encodeSrgbByte } from "#/pixels.ts";
import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.html-cases.page */
const PAGE = {
  width: 80,
  height: 56,
  size: "width:80px;height:56px",
  paint: "background:linear-gradient(#fd2 14px,transparent 14px),linear-gradient(90deg,#f40,#08f)",
} as const;

/** @hime5 effect-three.pixel-match.html-cases.make-page */
const makePage: Effect.Effect<HTMLElement> = Effect.sync(() => {
  const page = document.createElement("div");
  page.style.cssText = `${PAGE.size};${PAGE.paint}`;
  return page;
});

const nextPaint = (canvas: EventTarget): Effect.Effect<Event> =>
  Effect.callback<Event>((resume) => {
    const onPaint = (event: Event): void => {
      resume(Effect.succeed(event));
    };
    canvas.addEventListener("paint", onPaint, { once: true });
  });

const canvasOf = Effect.fn(function* canvasOf(linear: ArrayLike<number>) {
  const canvas = new OffscreenCanvas(PAGE.width, PAGE.height);
  const pen = yield* Effect.fromOption(Option.fromNullOr(canvas.getContext("2d")));
  const bytes = new Uint8ClampedArray(Array.from(linear, encodeSrgbByte));
  pen.putImageData(new ImageData(bytes, PAGE.width, PAGE.height), NOTHING, NOTHING);
  return canvas;
}, Effect.orDie);

const makeQuad = (page: HTMLElement): QuadMesh => {
  const map = Object.assign(new HTMLTexture(page), { colorSpace: SRGBColorSpace });
  const material = new MeshBasicNodeMaterial();
  material.colorNode = texture(map, uv().flipY());
  return new QuadMesh(material);
};

const readQuad = (renderer: WebGPURenderer, quad: QuadMesh): Effect.Effect<ArrayLike<number>> =>
  Effect.promise(() => {
    const target = new RenderTarget(PAGE.width, PAGE.height, {
      type: FloatType,
      colorSpace: LinearSRGBColorSpace,
    });
    renderer.setRenderTarget(target);
    quad.render(renderer);
    return renderer.readRenderTargetPixelsAsync(target, NOTHING, NOTHING, PAGE.width, PAGE.height);
  });

/** @hime5 effect-three.pixel-match.html-cases.open-renderer */
const openRenderer = Effect.promise(() => new WebGPURenderer().init()).pipe(
  Effect.tap((renderer) =>
    Effect.sync(() => {
      renderer.setSize(PAGE.width, PAGE.height);
    }),
  ),
);

/** @hime5 effect-three.pixel-match.html-cases.upstream-picture */
const UPSTREAM_PICTURE = await Effect.runPromise(
  Effect.gen(function* photograph() {
    const page = yield* makePage;
    const quad = makeQuad(page);
    const renderer = yield* openRenderer;
    document.body.append(renderer.domElement);
    quad.render(renderer);
    yield* nextPaint(renderer.domElement);
    const linear = yield* readQuad(renderer, quad);
    renderer.domElement.remove();
    return yield* canvasOf(linear);
  }),
);

/** @hime5 effect-three.pixel-match.html-cases.port-page */
const PORT_PAGE = await Effect.runPromise(
  Effect.gen(function* hang() {
    const element = yield* makePage;
    const map = createHtmlTexture({ id: "html", element, colorSpace: "srgb" });
    const board = yield* Effect.fromOption(Option.fromNullOr(element.parentElement));
    yield* nextPaint(board);
    return map;
  }),
);

const upstreamMaterial = (): MeshBasicNodeMaterial => {
  const map = Object.assign(new CanvasTexture(UPSTREAM_PICTURE), {
    colorSpace: SRGBColorSpace,
    generateMipmaps: false,
  });
  return new MeshBasicNodeMaterial({ map });
};

/** @hime5 effect-three.pixel-match.html-cases.port-picture */
const PORT_PICTURE = createCanvasTexture({
  id: "picture",
  source: UPSTREAM_PICTURE,
  colorSpace: "srgb",
  mipmaps: false,
});

/** @hime5 effect-three.pixel-match.html-cases.pasted-pages */
export const HTML_CASES: readonly SurfaceCase[] = [
  {
    name: "an element of the page",
    upstream: upstreamMaterial,
    port: (id) => basicMaterial({ id, map: PORT_PAGE }),
    lights: [],
  },
  {
    name: "a small picture without smaller copies",
    upstream: upstreamMaterial,
    port: (id) => basicMaterial({ id, map: PORT_PICTURE }),
    lights: [],
  },
];
