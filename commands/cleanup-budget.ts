let deadline: number | undefined;

export function setCleanupDeadline(value: number): void {
  deadline = value;
}

export function cleanupExpired(now = performance.now()): boolean {
  return deadline !== undefined && deadline <= now;
}

export function cleanupTimeout(maximum?: number): number | undefined {
  if (deadline === undefined) return maximum;
  const remaining = Math.floor(deadline - performance.now());
  if (remaining <= 0) throw new Error('Cleanup time budget exhausted; remaining work will be retried.');
  return Math.min(maximum ?? 10_000, remaining, 20_000);
}
