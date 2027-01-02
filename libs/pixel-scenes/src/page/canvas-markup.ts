import { createCanvasElement, threeRevision } from "@effect-three/runtime/page";
import { Effect } from "effect";
import { REVISION, createCanvasElement as createUpstreamCanvas } from "three";

/** @hime5 effect-three.pixel-match.page-parts */
interface PageParts {
  readonly markup: string;
  readonly revision: string;
}

/** @hime5 effect-three.pixel-match.both-pages */
interface BothPages {
  readonly port: PageParts;
  readonly upstream: PageParts;
}

export const recordPage: Effect.Effect<BothPages> = createCanvasElement.pipe(
  Effect.map((canvas) => ({
    port: { markup: canvas.outerHTML, revision: threeRevision() },
    upstream: { markup: createUpstreamCanvas().outerHTML, revision: REVISION },
  })),
);
