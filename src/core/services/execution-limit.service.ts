export class ExecutionLimitService {
  private readonly active = new Set<AbortController>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  async run<T>(operation: (signal: AbortSignal) => Promise<T>, busyError: Error): Promise<T> {
    if (this.active.size >= this.limit) throw busyError;
    const controller = new AbortController();
    this.active.add(controller);
    try {
      return await operation(controller.signal);
    } finally {
      this.active.delete(controller);
    }
  }

  cancel(): void {
    for (const controller of this.active) controller.abort();
  }
}
