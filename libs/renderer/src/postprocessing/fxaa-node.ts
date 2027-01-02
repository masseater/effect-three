import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslTextureSize, tslVec2, tslVec4 } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { buildFxaa } from "./fxaa-expr.ts";
import { tslRtt } from "./render-to-texture.ts";
import { resolveSampleableTexture } from "./texture-input.ts";
import type { TslVec4Expr } from "./texture-input.ts";

/** @hime5 effect-three.post.fxaa-node.node */
export interface FxaaGraphNode extends TslVec4Expr {
  readonly kind: "fxaa";
  readonly source: unknown;
  readonly dispose: () => void;
}

export const tslFxaa = (source: unknown): FxaaGraphNode => {
  const given = resolveSampleableTexture(source);
  const own = Option.match(given, {
    onNone: () => Option.some(tslRtt(source)),
    onSome: () => Option.none(),
  });
  const image = given.pipe(
    Option.orElse(() => own),
    Option.getOrThrow,
  );
  const texel = tslVec2(WHOLE).div(tslVec2(tslTextureSize(image, NOTHING)));
  const color = buildFxaa((uv) => tslVec4(image.sample(uv).level(NOTHING)), tslVec2(texel));
  return Object.assign(color, {
    kind: "fxaa" as const,
    source: image,
    dispose: (): void => {
      if (Option.isSome(own)) {
        own.value.dispose();
      }
    },
  });
};
