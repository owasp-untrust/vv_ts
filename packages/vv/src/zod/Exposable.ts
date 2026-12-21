export interface Exposable<T> {
  exposeUnchecked(): T;
  toPublicValue(): unknown;
  toPublicString(): string;
}

export type ExposedTypeT<V extends Exposable<unknown>> = ReturnType<V["exposeUnchecked"]>;
