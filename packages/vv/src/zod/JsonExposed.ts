import type { Exposable, ExposedType } from "./Exposable.js";

export class JsonExposed<V extends Exposable<unknown>> implements Exposable<ExposedType<V>> {
  readonly #value: V;
  constructor(value: V) { this.#value = value; Object.freeze(this); }
  static isJsonExposed(value: unknown): value is JsonExposed<Exposable<unknown>> { return typeof value === "object" && value !== null && #value in value; }
  exposeUnchecked(): ExposedType<V> { return this.#value.exposeUnchecked() as ExposedType<V>; }
  toPublicValue(): ReturnType<V["toPublicValue"]> { return this.#value.toPublicValue() as ReturnType<V["toPublicValue"]>; }
  toPublicString(): string { return this.#value.toPublicString(); }
  toString(): string { return this.toPublicString(); }
  toJSON(): ExposedType<V> { return this.exposeUnchecked(); }
  [Symbol.toPrimitive](): string { return this.toString(); }
}
