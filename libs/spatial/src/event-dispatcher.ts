/** @hime5 effect-three.spatial.events.event */
export interface TypedEvent {
  readonly type: string;
}

export interface EventDispatcher<TEvent extends TypedEvent, TTarget> {
  readonly addEventListener: (
    type: TEvent["type"],
    listener: (event: TEvent & Readonly<{ target: TTarget }>) => void,
  ) => void;
  readonly hasEventListener: (
    type: TEvent["type"],
    listener: (event: TEvent & Readonly<{ target: TTarget }>) => void,
  ) => boolean;
  readonly removeEventListener: (
    type: TEvent["type"],
    listener: (event: TEvent & Readonly<{ target: TTarget }>) => void,
  ) => void;
  readonly dispatchEvent: (event: TEvent) => void;
}
