export function shouldRegenerateClassSchedule(
  previous: { day: string; time: string } | null | undefined,
  next: { day: string; time: string },
): boolean {
  if (!previous) return true;
  return previous.day !== next.day || previous.time !== next.time;
}
