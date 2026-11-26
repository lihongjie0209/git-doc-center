import type { ResourceHandler, ResourceMethod } from "./resource-file.js";
type Send = (message: object, callback: (error: Error | null) => void) => void;
/** Correlate worker resource calls separately from page-render replies. */
export function createWorkerResources(send: Send) {
  let next = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  return {
    call(
      renderId: number,
      method: ResourceMethod,
      args: unknown[],
    ): ReturnType<ResourceHandler> {
      return new Promise((resolve, reject) => {
        const rpcId = ++next;
        pending.set(rpcId, { resolve, reject });
        send(
          { type: "resource-call", rpcId, renderId, method, args },
          (error) => {
            if (error) {
              pending.delete(rpcId);
              reject(error);
            }
          },
        );
      });
    },
    accept(message: any): boolean {
      if (message.type !== "resource-result") return false;
      const request = pending.get(message.rpcId);
      if (!request) return true;
      pending.delete(message.rpcId);
      if (message.error)
        request.reject(
          Object.assign(new Error(message.error.message), {
            statusCode: message.error.statusCode,
          }),
        );
      else request.resolve(message.result);
      return true;
    },
  };
}
