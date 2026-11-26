export interface Exposable<T> {
  exposeUnchecked(): T;
  toPublicValue(): unknown;
  toPublicString(): string;
}

export type ExposedType<V extends Exposable<unknown>> = ReturnType<V["exposeUnchecked"]>;
