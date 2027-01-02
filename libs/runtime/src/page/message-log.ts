import { Array as EffArray, Option } from "effect";

/** @hime5 effect-three.runtime.page.message-kind */
type MessageKind = "log" | "warn" | "error";

/** @hime5 effect-three.runtime.page.console-function */
type ConsoleFunction = (kind: MessageKind, message: string, ...rest: readonly unknown[]) => void;

type MessagePage = Readonly<Pick<Console, MessageKind>>;

/** @hime5 effect-three.runtime.page.message-log */
interface MessageLog {
  readonly setConsoleFunction: (write: Option.Option<ConsoleFunction>) => void;
  readonly getConsoleFunction: () => Option.Option<ConsoleFunction>;
  readonly log: (message: string, ...rest: readonly unknown[]) => void;
  readonly warn: (message: string, ...rest: readonly unknown[]) => void;
  readonly warnOnce: (message: string, ...rest: readonly unknown[]) => void;
  readonly error: (message: string, ...rest: readonly unknown[]) => void;
}

class MessageLogImpl implements MessageLog {
  #write: Option.Option<ConsoleFunction> = Option.none();
  readonly #shown = new Set<string>();
  readonly #page: MessagePage;

  public constructor(page: MessagePage) {
    this.#page = page;
  }

  public setConsoleFunction(write: Option.Option<ConsoleFunction>): void {
    this.#write = write;
  }

  public getConsoleFunction(): Option.Option<ConsoleFunction> {
    return this.#write;
  }

  #send(kind: MessageKind, message: string, rest: readonly unknown[]): void {
    const shown = `THREE.${message}`;
    if (Option.isSome(this.#write)) {
      this.#write.value(kind, shown, ...rest);
    } else {
      this.#page[kind](shown, ...rest);
    }
  }

  public log(message: string, ...rest: readonly unknown[]): void {
    this.#send("log", message, rest);
  }

  public warn(message: string, ...rest: readonly unknown[]): void {
    this.#send("warn", message, rest);
  }

  public error(message: string, ...rest: readonly unknown[]): void {
    this.#send("error", message, rest);
  }

  public warnOnce(message: string, ...rest: readonly unknown[]): void {
    const whole = EffArray.join(EffArray.map(String)([message, ...rest]), " ");
    if (!this.#shown.has(whole)) {
      this.#shown.add(whole);
      this.warn(message, ...rest);
    }
  }
}

export const createMessageLog = (page: MessagePage = console): MessageLog =>
  new MessageLogImpl(page);
