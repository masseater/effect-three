import { GpuRenderer } from "@effect-three/renderer/renderer";
import { createExternalTexture } from "@effect-three/shading/textures";
import { tslTexture } from "@effect-three/tsl/tsl";
import { Effect, Option } from "effect";
import { texture } from "three/tsl";
import { ExternalTexture } from "three/webgpu";

import { PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { NATIVE_PICTURE, makeNativeTexture, upstreamDevice } from "./native-picture.ts";

const externalCase = (): SurfaceCase => {
  const source = new ExternalTexture();
  const handle = createExternalTexture({
    id: "external-picture",
    width: NATIVE_PICTURE.side,
    height: NATIVE_PICTURE.side,
    minFilter: "linear",
    magFilter: "linear",
  });
  const { name, upstream, port, lights } = nodeSurface({
    name: "a picture made outside",
    upstream: texture(source, UPSTREAM.uv).rgb,
    port: tslTexture(handle, PORT.uv).rgb,
  });
  return {
    name,
    upstream,
    port,
    lights,
    before: {
      upstream: (renderer): void => {
        const made = upstreamDevice(renderer).pipe(Option.map(makeNativeTexture));
        source.sourceTexture = Option.getOrNull(made);
        source.needsUpdate = true;
      },
      port: Effect.gen(function* lend() {
        const renderer = yield* GpuRenderer;
        const device = yield* renderer.getNativeDevice.pipe(Effect.flatMap(Effect.fromOption));
        handle.sourceTexture = yield* Effect.sync(() => makeNativeTexture(device));
        handle.needsUpdate = true;
      }).pipe(Effect.orDie),
    },
  };
};

/** @hime5 effect-three.pixel-match.external-cases */
export const EXTERNAL_CASES: readonly SurfaceCase[] = [externalCase()];
