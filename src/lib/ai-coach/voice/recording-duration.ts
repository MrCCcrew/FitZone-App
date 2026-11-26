export function resolveRecordedDurationMs(
  metadataSeconds: number | null,
  startedAtMs: number,
  stoppedAtMs: number,
): number {
  if (
    metadataSeconds !== null &&
    Number.isFinite(metadataSeconds) &&
    metadataSeconds > 0
  ) {
    return Math.round(metadataSeconds * 1000);
  }

  if (
    !Number.isFinite(startedAtMs) ||
    !Number.isFinite(stoppedAtMs)
  ) {
    return 0;
  }

  return Math.max(0, Math.round(stoppedAtMs - startedAtMs));
}
