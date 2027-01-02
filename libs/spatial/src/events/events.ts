import { Array as EffArray, pipe } from "effect";

import type { EventDispatcher, TypedEvent } from "#/event-dispatcher.ts";

export const createEventDispatcher = <TEvent extends TypedEvent, TTarget>(
  target: TTarget,
): EventDispatcher<TEvent, TTarget> => {
  type Listener = Parameters<EventDispatcher<TEvent, TTarget>["addEventListener"]>[1];
  const listeners = new Map<string, readonly Listener[]>();
  const listenersOf = (type: string): readonly Listener[] => listeners.get(type) ?? [];
  return {
    addEventListener: (type, listener): void => {
      const known = listenersOf(type);
      if (!known.includes(listener)) {
        listeners.set(type, [...known, listener]);
      }
    },
    hasEventListener: (type, listener): boolean => listenersOf(type).includes(listener),
    removeEventListener: (type, listener): void => {
      const kept = pipe(
        listenersOf(type),
        EffArray.filter((known) => known !== listener),
      );
      listeners.set(type, kept);
    },
    dispatchEvent: (event): void => {
      for (const listener of listenersOf(event.type)) {
        listener({ ...event, target });
      }
    },
  };
};
