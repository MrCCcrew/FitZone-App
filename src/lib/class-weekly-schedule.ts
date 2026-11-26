type WeeklyClass = {
  weeklyDay?: string | null;
  weeklyTime?: string | null;
};

type ScheduleOccurrence = {
  date: Date;
  time: string;
};

const DAYS_AR = [
  "\u0627\u0644\u0623\u062d\u062f",
  "\u0627\u0644\u0627\u062b\u0646\u064a\u0646",
  "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
  "\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621",
  "\u0627\u0644\u062e\u0645\u064a\u0633",
  "\u0627\u0644\u062c\u0645\u0639\u0629",
  "\u0627\u0644\u0633\u0628\u062a",
] as const;

export function resolveClassWeeklySchedule(
  gymClass: WeeklyClass,
  firstSchedule: ScheduleOccurrence | null | undefined,
) {
  const fallbackDay = firstSchedule
    ? DAYS_AR[new Date(firstSchedule.date).getUTCDay()]
    : DAYS_AR[0];

  return {
    day: gymClass.weeklyDay || fallbackDay,
    time: gymClass.weeklyTime || firstSchedule?.time || "06:00",
  };
}
