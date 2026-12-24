import { useQuery, useQueryClient } from "@tanstack/react-query";
import { classesApi } from "@/features/classes/api/classesApi";
import { classesKeys } from "@/features/classes/queries/classesQueries";
import type { StudentClass } from "@/features/classes/types/class";
import { HttpError } from "@/shared/lib/http/http";

const zone = "America/Bahia";
const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
const timeFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
});
const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function todayKey() {
  return dateFormat.format(new Date());
}

export function civilDate(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

export function monthDays(month: string) {
  const first = civilDate(month + "-01");
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => month + "-" + String(i + 1).padStart(2, "0"));
}

// DRF renders date fields as DD/MM/YYYY. Compare civil dates without a UTC conversion.
function classDate(value: string) {
  const key = value.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error("Data de turma inválida");
  return key;
}

async function activeClasses() {
  const items = new Map<number, StudentClass>();
  for (let page = 1; ; page++) {
    const { results, count, next } = await classesApi.list({
      page,
      page_size: 100,
      is_active: "true",
    });
    const previous = items.size;
    for (const item of results) {
      items.set(item.id, {
        ...item,
        start_date: classDate(item.start_date),
        finish_date: classDate(item.finish_date),
      });
    }
    if (!next && items.size === count) return [...items.values()].filter((item) => item.is_active);
    if (!next || items.size === previous || items.size >= count)
      throw new Error("Lista de turmas incompleta");
  }
}

async function liveEvents(id: string) {
  try {
    const schedule = await classesApi.scheduleByClass(id);
    return schedule.events
      .filter((event) => event.lesson.lesson_type === "live")
      .map((event) => {
        const instant = new Date(event.scheduled_datetime);
        return {
          day: dateFormat.format(instant),
          time: timeFormat.format(instant),
          lesson: event.lesson.name,
        };
      });
  } catch (error) {
    // Only an absent schedule permits weekly recurrence. An empty schedule is authoritative.
    if (
      error instanceof HttpError &&
      error.status === 404 &&
      error.message === "Cronograma não encontrado para esta turma."
    )
      return null;
    throw error;
  }
}

type Meeting = { group: StudentClass; time: string; lesson?: string };

export function useClassCalendar(month: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: [...classesKeys.all, "calendar", month],
    queryFn: async ({ signal }) => {
      const days = monthDays(month);
      const groups = await client.fetchQuery({
        queryKey: [...classesKeys.all, "calendar-groups"],
        queryFn: activeClasses,
      });
      const relevant = groups.filter(
        (group) => group.start_date <= days[days.length - 1] && group.finish_date >= days[0],
      );
      const result: Record<string, Meeting[]> = {};
      // Bound concurrent requests and reuse schedules when switching months.
      for (let offset = 0; offset < relevant.length; offset += 4) {
        signal.throwIfAborted();
        await Promise.all(
          relevant.slice(offset, offset + 4).map(async (group) => {
            const id = String(group.id);
            const events = await client.fetchQuery({
              queryKey: [...classesKeys.scheduleByClass(id), "calendar"],
              queryFn: () => liveEvents(id),
            });
            const allowed = group.days_of_week.map((d) => d.trim().toLowerCase().slice(0, 3));
            const meetings =
              events ??
              days
                .filter((day) => allowed.includes(weekdays[civilDate(day).getDay()]))
                .map((day) => ({ day, time: group.time.slice(0, 5) }));
            for (const { day, ...meeting } of meetings) {
              if (day.startsWith(month) && day >= group.start_date && day <= group.finish_date) {
                (result[day] ??= []).push({ group, ...meeting });
              }
            }
          }),
        );
      }
      for (const list of Object.values(result))
        list.sort((a, b) => a.time.localeCompare(b.time) || a.group.id - b.group.id);
      return result;
    },
  });
}
