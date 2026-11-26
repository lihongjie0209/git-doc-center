/** Bounded FIFO admission with a deadline that includes time spent waiting. */
export class TaskQueue {
  private running = 0;
  private waiting: Array<() => void> = [];
  constructor(
    private concurrency: number,
    private capacity: number,
    private timeoutMs: number,
  ) {}
  run<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (
      this.running >= this.concurrency &&
      this.waiting.length >= this.capacity
    )
      return Promise.reject(
        Object.assign(new Error("Queue full"), { statusCode: 503 }),
      );
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        const index = this.waiting.indexOf(start);
        if (index !== -1) this.waiting.splice(index, 1);
        const error = Object.assign(new Error("Operation deadline exceeded"), {
          statusCode: 504,
        });
        controller.abort(error);
        reject(error);
      }, this.timeoutMs);
      const start = () => {
        this.running++;
        Promise.resolve()
          .then(() => operation(controller.signal))
          .then(resolve, reject)
          .finally(() => {
            clearTimeout(timer);
            this.running--;
            this.waiting.shift()?.();
          });
      };
      if (this.running < this.concurrency) start();
      else this.waiting.push(start);
    });
  }
}
