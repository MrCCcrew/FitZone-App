const DAYS_AR = [
  "\u0627\u0644\u0623\u062d\u062f",
  "\u0627\u0644\u0627\u062b\u0646\u064a\u0646",
  "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
  "\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621",
  "\u0627\u0644\u062e\u0645\u064a\u0633",
  "\u0627\u0644\u062c\u0645\u0639\u0629",
  "\u0627\u0644\u0633\u0628\u062a",
];

type ExistingSlot = {
  id: string;
  date: Date;
  time: string;
};

export function selectObsoleteUnbookedScheduleIds(
  slots: ExistingSlot[],
  nextDay: string,
  nextTime: string,
): string[] {
  const dayIndex = DAYS_AR.findIndex((day) => day === nextDay);
  if (dayIndex < 0) {
    throw new Error("INVALID_WEEKLY_DAY");
  }

  return slots
    .filter(
      (slot) =>
        slot.time !== nextTime ||
        new Date(slot.date).getUTCDay() !== dayIndex,
    )
    .map((slot) => slot.id);
}
