import { gzip } from "node:zlib";
import { promisify } from "node:util";
import type { RenderResult } from "./runtime.js";
const compress = promisify(gzip);
/** Encoded variants live only as long as the bounded page cache retains their result. */
export class HtmlResponse {
  private encoded = new WeakMap<RenderResult, Promise<Buffer>>();
  async body(
    result: RenderResult,
    acceptEncoding = "",
  ): Promise<{ body: Buffer | string; encoding?: string }> {
    const encodings = new Map(
      acceptEncoding
        .toLowerCase()
        .split(",")
        .map((part) => {
          const [name, ...params] = part.trim().split(";");
          const parameter = params.find((value) =>
            value.trim().startsWith("q="),
          );
          const quality = parameter ? Number(parameter.trim().slice(2)) : 1;
          return [
            name.trim(),
            Number.isFinite(quality) && quality >= 0 && quality <= 1
              ? quality
              : 0,
          ];
        }),
    );
    const quality = encodings.get("gzip") ?? encodings.get("*") ?? 0;
    const identity =
      encodings.get("identity") ?? (encodings.get("*") === 0 ? 0 : 1);
    if (quality <= 0 && identity <= 0)
      throw Object.assign(new Error("No acceptable HTML encoding"), {
        statusCode: 406,
      });
    if (
      quality > 0 &&
      quality >= (encodings.get("identity") ?? 0) &&
      (Buffer.byteLength(result.html) >= 1024 || identity === 0)
    ) {
      let pending = this.encoded.get(result);
      if (!pending) {
        pending = compress(result.html, { level: 4 });
        this.encoded.set(result, pending);
        pending.catch(() => this.encoded.delete(result));
      }
      return { body: await pending, encoding: "gzip" };
    }
    return { body: result.html };
  }
}
