/** Minimal key contract: JsonMap stores and compares keys by their validated string value. */
export interface JsonMapKey {
  exposeUnchecked(): string;
}
// UNTRUST-ALLOW-RECORD: The JSON serialization boundary requires an ordinary string-keyed object; using Map would change JSON.stringify output and consumers' wire format.
type JsonRecordT<Value> = Record<string, Value>;

export class JsonMap<K extends JsonMapKey, V> implements Iterable<readonly [K, V]> {
  readonly #entries = new Map<string, { readonly key: K; value: V }>();
  get size(): number {
    return this.#entries.size;
  }

  set(key: K, value: V): this {
    if (Object.isFrozen(this)) throw new TypeError("Cannot modify a protected JsonMap.");
    const canonical: string = key.exposeUnchecked();
    const old: { readonly key: K; value: V } | undefined = this.#entries.get(canonical);
    if (old) old.value = value;
    else this.#entries.set(canonical, { key, value });
    return this;
  }

  get(key: K): V | undefined {
    return this.#entries.get(key.exposeUnchecked())?.value;
  }

  has(key: K): boolean {
    return this.#entries.has(key.exposeUnchecked());
  }

  hasCanonical(key: string): boolean {
    return this.#entries.has(key);
  }

  delete(key: K): boolean {
    if (Object.isFrozen(this)) throw new TypeError("Cannot modify a protected JsonMap.");
    return this.#entries.delete(key.exposeUnchecked());
  }

  *entries(): IterableIterator<readonly [K, V]> {
    for (const { key, value } of this.#entries.values()) yield [key, value] as const;
  }

  [Symbol.iterator](): IterableIterator<readonly [K, V]> {
    return this.entries();
  }

  toJSON(): object {
    const output: JsonRecordT<V> = {};
    for (const [key, value] of this) {
      Object.defineProperty(output, key.exposeUnchecked(), {
        value,
        enumerable: true,
        writable: false,
        configurable: false,
      });
    }
    return output;
  }
}
