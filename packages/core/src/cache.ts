/** Bounded process-local cache for immutable Git objects; concurrent reads coalesce. */
export class ObjectCache {
  private entries = new Map<string, Promise<string>>();
  private sizes = new Map<string, number>();
  private bytes = 0;
  constructor(
    private capacity = 256,
    private maxBytes = 16 * 1024 * 1024,
  ) {}
  private remove(key: string) {
    this.bytes -= this.sizes.get(key) ?? 0;
    this.sizes.delete(key);
    this.entries.delete(key);
  }
  get(key: string, load: () => Promise<string>) {
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }
    const pending = load()
      .then((value) => {
        if (this.entries.get(key) === pending) {
          const bytes = Buffer.byteLength(value);
          this.sizes.set(key, bytes);
          this.bytes += bytes;
          while (this.bytes > this.maxBytes)
            this.remove(this.entries.keys().next().value!);
        }
        return value;
      })
      .catch((error) => {
        if (this.entries.get(key) === pending) this.remove(key);
        throw error;
      });
    this.entries.set(key, pending);
    if (this.entries.size > this.capacity)
      this.remove(this.entries.keys().next().value!);
    return pending;
  }
}
