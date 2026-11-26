import type { RenderResult } from "./runtime.js";
/** Opt-in cache for deterministic public HTML, with bounded memory and single-flight rendering. */
export class PageCache {
  private entries = new Map<
    string,
    { value: RenderResult; expires: number; bytes: number }
  >();
  private pending = new Map<string, Promise<RenderResult>>();
  private bytes = 0;
  constructor(
    private capacity = 256,
    private maxBytes = 64 * 1024 * 1024,
  ) {}
  private remove(key: string) {
    const value = this.entries.get(key);
    if (value) this.bytes -= value.bytes;
    this.entries.delete(key);
  }
  get(
    key: string,
    ttlMs: number,
    render: () => Promise<RenderResult>,
  ): Promise<RenderResult> {
    if (ttlMs <= 0) return render();
    const hit = this.entries.get(key);
    if (hit && hit.expires > Date.now()) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return Promise.resolve(hit.value);
    }
    if (hit) this.remove(key);
    const inflight = this.pending.get(key);
    if (inflight) return inflight;
    const request = Promise.resolve()
      .then(render)
      .then((value) => {
        const bytes = Buffer.byteLength(value.html);
        if (value.status === 200 && !value.redirect && bytes <= this.maxBytes) {
          this.entries.set(key, { value, expires: Date.now() + ttlMs, bytes });
          this.bytes += bytes;
          while (
            this.entries.size > this.capacity ||
            this.bytes > this.maxBytes
          )
            this.remove(this.entries.keys().next().value!);
        }
        return value;
      })
      .finally(() => {
        this.pending.delete(key);
      });
    this.pending.set(key, request);
    return request;
  }
}
