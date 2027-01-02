import type { RenderBundleDescriptor } from "#/types.ts";

export const countBundleInstances = (bundle: RenderBundleDescriptor): number => {
  let total = 0;
  for (const cmd of bundle.commands) {
    total += cmd.instanceCount;
  }
  return total;
};
