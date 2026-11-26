import { it, expect, vi } from "vitest";
import { TaskQueue } from "../../packages/core/src/task-queue.js";
it("bounds running and queued jobs and preserves FIFO after failures", async () => {
  const queue = new TaskQueue(1, 1, 1000);
  let finish!: () => void;
  const first = queue.run(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const second = queue.run(async () => {
    throw new Error("failure");
  });
  const failure = expect(second).rejects.toThrow("failure");
  await expect(queue.run(async () => 3)).rejects.toMatchObject({
    statusCode: 503,
  });
  await Promise.resolve();
  finish();
  await first;
  await failure;
  await expect(queue.run(async () => 4)).resolves.toBe(4);
});
it("includes queue waiting in the deadline and aborts active work without prematurely freeing its slot", async () => {
  vi.useFakeTimers();
  try {
    const queue = new TaskQueue(1, 1, 100);
    let signal!: AbortSignal;
    let finish!: () => void;
    const first = queue.run((s) => {
      signal = s;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const secondWork = vi.fn(async () => 2);
    const second = queue.run(secondWork);
    const failures = [
      expect(first).rejects.toMatchObject({ statusCode: 504 }),
      expect(second).rejects.toMatchObject({ statusCode: 504 }),
    ];
    await vi.advanceTimersByTimeAsync(101);
    await Promise.all(failures);
    expect(signal.aborted).toBe(true);
    expect(secondWork).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    await expect(queue.run(async () => 3)).resolves.toBe(3);
  } finally {
    vi.useRealTimers();
  }
});
