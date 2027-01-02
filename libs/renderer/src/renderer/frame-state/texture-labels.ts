import { normalizeTextureInput } from "#/renderer/targets/index.ts";
import type { TextureInput } from "#/types.ts";

export const resolveTextureLabel = (texture: TextureInput): string =>
  normalizeTextureInput(texture).id;
