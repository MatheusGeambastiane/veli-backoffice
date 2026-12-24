"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import { civilDate, monthDays, todayKey, useClassCalendar } from "../queries/classCalendar";

const dateLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });

export function ClassCalendar() {
  const [selected, select] = useState(todayKey);
  const month = selected.slice(0, 7);
  const days = monthDays(month);
  const first = civilDate(days[0]);
  const today = todayKey();
  const calendar = useClassCalendar(month);
  const meetings = calendar.data?.[selected] ?? [];

  function move(delta: number) {
    const target = new Date(first.getFullYear(), first.getMonth() + delta, 1);
    const key = target.getFullYear() + "-" + String(target.getMonth() + 1).padStart(2, "0");
    select(key === todayKey().slice(0, 7) ? todayKey() : key + "-01");
  }

  return (
    <section
      aria-labelledby="class-calendar"
      className="rounded-lg border border-border/80 bg-card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="class-calendar" className="text-lg font-semibold">
          Calendário de aulas
        </h2>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => select(todayKey())}>
            Hoje
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-9 px-0"
            aria-label="Mês anterior"
            onClick={() => move(-1)}
          >
            <ChevronLeft size={18} />
          </Button>
          <h3
            aria-live="polite"
            className="min-w-32 text-center text-sm font-medium first-letter:uppercase"
          >
            {monthLabel.format(first)}
          </h3>
          <Button
            variant="ghost"
            size="sm"
            className="w-9 px-0"
            aria-label="Próximo mês"
            onClick={() => move(1)}
          >
            <ChevronRight size={18} />
          </Button>
        </div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="grid min-w-0 grid-cols-7 gap-1 self-start text-center sm:gap-2">
          {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((day) => (
            <span key={day} className="pb-1 text-xs font-medium text-muted-foreground">
              {day}
            </span>
          ))}
          {days.map((day, i) => {
            const count = calendar.isError ? undefined : calendar.data?.[day]?.length;
            const active = selected === day;
            const label = count ? (count === 1 ? "1 aula" : count + " aulas") : "";
            return (
              <button
                type="button"
                key={day}
                aria-pressed={active}
                aria-current={day === today ? "date" : undefined}
                aria-label={[dateLabel.format(civilDate(day)), label].filter(Boolean).join(", ")}
                onClick={() => select(day)}
                style={i === 0 ? { gridColumnStart: ((first.getDay() + 6) % 7) + 1 } : undefined}
                className={cn(
                  "flex h-12 flex-col items-center justify-center rounded-md text-sm tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring sm:h-14",
                  count ? "bg-primary/10 font-semibold text-primary" : "bg-muted/30",
                  day === today && "ring-1 ring-inset ring-primary",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "hover:bg-accent hover:text-accent-foreground",
                )}
              >
                {i + 1}
                <span aria-hidden className="flex h-4 items-center text-[11px]">
                  <span className="hidden sm:inline">{label}</span>
                  {count ? <span className="size-1.5 rounded-full bg-current sm:hidden" /> : null}
                </span>
              </button>
            );
          })}
        </div>
        <div
          className="min-w-0 border-t pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5"
          aria-live="polite"
        >
          <h3 className="mb-3 text-sm font-semibold first-letter:uppercase">
            {dateLabel.format(civilDate(selected))}
          </h3>
          {calendar.isPending ? (
            <p role="status">Carregando aulas…</p>
          ) : calendar.isError ? (
            <div role="alert" className="space-y-3 text-sm">
              <p>Não foi possível carregar as aulas.</p>
              <Button size="sm" variant="outline" onClick={() => calendar.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : meetings.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma aula programada para este dia.</p>
          ) : (
            <ul className="space-y-2 lg:max-h-96 lg:overflow-y-auto">
              {meetings.map(({ group, time, lesson }, index) => {
                const total = group.total_students;
                return (
                  <li
                    key={group.id + "-" + index}
                    className="space-y-1 rounded-lg border border-border/70 p-3 text-sm wrap-anywhere"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <time className="font-semibold text-primary">{time}</time>
                      <span className="flex items-center gap-1.5 rounded-full bg-muted px-2 py-1 text-xs font-medium">
                        <Users size={14} />
                        {Number.isInteger(total) && total >= 0
                          ? total === 1
                            ? "1 aluno"
                            : total + " alunos"
                          : "Total indisponível"}
                      </span>
                    </div>
                    <p className="font-medium">
                      {group.course_name} · Turma #{group.id}
                    </p>
                    {group.name &&
                      !group.name.startsWith(group.course_name + " · ") &&
                      group.name !== group.course_name && <p>{group.name}</p>}
                    {lesson && <p className="text-xs text-muted-foreground">{lesson}</p>}
                    {group.teacher_full_name && (
                      <p className="text-xs text-muted-foreground">
                        Prof. {group.teacher_full_name}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
