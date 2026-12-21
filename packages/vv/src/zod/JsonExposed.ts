import type { Exposable, ExposedTypeT } from "./Exposable.js";

export class JsonExposed<V extends Exposable<unknown>> implements Exposable<ExposedTypeT<V>> {
  readonly #value: V;
  constructor(value: V) { this.#value = value; Object.freeze(this); }
  static isJsonExposed(value: unknown): value is JsonExposed<Exposable<unknown>> { return typeof value === "object" && value !== null && #value in value; }
  exposeUnchecked(): ExposedTypeT<V> { return this.#value.exposeUnchecked() as ExposedTypeT<V>; }
  toPublicValue(): ReturnType<V["toPublicValue"]> { return this.#value.toPublicValue() as ReturnType<V["toPublicValue"]>; }
  toPublicString(): string { return this.#value.toPublicString(); }
  toString(): string { return this.toPublicString(); }
  toJSON(): ExposedTypeT<V> { return this.exposeUnchecked(); }
  [Symbol.toPrimitive](): string { return this.toString(); }
}
