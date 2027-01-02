import { tslScreenUV } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { screenUV } from "three/tsl";

import { nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { PORT_POST } from "./post-port.ts";
import type { PortImage } from "./post-port.ts";
import { updatePort } from "./post-update.ts";
import { UPSTREAM_POST } from "./post-upstream.ts";
import type { UpstreamImage } from "./post-upstream.ts";
import type { ShadeOptions } from "./post-view.ts";

const pairSurface = (name: string, upstream: UpstreamImage, port: PortImage): SurfaceCase => {
  const surface = nodeSurface({
    name,
    upstream: upstream.sample(screenUV).rgb,
    port: port.sample(tslScreenUV()).rgb,
  });
  return { ...surface, before: { port: updatePort(port) } };
};

const shadeSurface = (name: string, options: ShadeOptions): SurfaceCase =>
  pairSurface(name, UPSTREAM_POST.shade(options), PORT_POST.shade(options));

/** @hime5 effect-three.pixel-match.post-cases.images */
const IMAGE_CASES = [
  ["bloom", "glow"],
  ["bloom with defaults", "plainGlow"],
  ["fxaa", "smooth"],
  ["render output", "output"],
] as const;

/** @hime5 effect-three.pixel-match.post-cases */
export const POST_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(([name, key]: (typeof IMAGE_CASES)[number]) =>
    pairSurface(name, UPSTREAM_POST[key](), PORT_POST[key]()),
  )(IMAGE_CASES),
  shadeSurface("ao", { samples: 16, resolutionScale: 1 }),
  shadeSurface("ao with many samples", { samples: 32, resolutionScale: 1 }),
  shadeSurface("ao at half resolution", { samples: 16, resolutionScale: 0.5 }),
  {
    ...pairSurface("a pass on a smoothed screen", UPSTREAM_POST.picture(), PORT_POST.picture()),
    isSmoothed: true,
  },
];
