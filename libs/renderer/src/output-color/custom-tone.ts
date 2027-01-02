import type { CustomTone } from "#/types.ts";

export const customToneMapping = (id: string, curve: CustomTone["curve"]): CustomTone => ({
  id,
  curve,
});
