import type { DrawOrder } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.draw-ordering.store */
export interface DrawOrdering {
  readonly current: () => DrawOrder;
  readonly choose: (order: DrawOrder) => void;
}

export const createDrawOrdering = (): DrawOrdering => {
  let chosen: DrawOrder = {};
  return {
    current: () => chosen,
    choose: (order): void => {
      chosen = order;
    },
  };
};
