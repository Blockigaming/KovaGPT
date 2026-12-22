import { useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CalendarBlock } from "@/lib/interactive-ui.mjs";

const monthLabel = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const sunday = Date.UTC(2024, 0, 7);
const dayMillis = 86_400_000;

export function ResponseCalendar({ block }: { block: CalendarBlock }) {
  const heading = useId();
  const [selected, setSelected] = useState(block.date);
  const [month, setMonth] = useState(() => new Date(`${block.date.slice(0, 7)}-01T00:00:00.000Z`));
  const events = block.events.filter(({ date }) => date === selected);
  const at = (delta: number) => {
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth() + delta);
    return next;
  };
  const nextMonth = at(1);
  const days = Math.round((nextMonth.getTime() - month.getTime()) / dayMillis);
  const offset = month.getUTCDay();
  return (
    <section aria-labelledby={heading} className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]">
      <h3 id={heading} className="font-semibold">
        {block.title}
      </h3>
      <div className="flex items-center justify-between gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Previous month"
          onClick={() => setMonth(at(-1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p role="status" className="font-medium">
          {monthLabel.format(month)}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Next month"
          onClick={() => setMonth(nextMonth)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {Array.from({ length: 7 }, (_, day) => (
          <span key={day} className="text-xs text-muted-foreground">
            {weekday.format(sunday + day * dayMillis)}
          </span>
        ))}
        {Array.from({ length: offset }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: days }, (_, index) => {
          const date = new Date(month.getTime() + index * dayMillis);
          const key = date.toISOString().slice(0, 10);
          const count = block.events.filter((event) => event.date === key).length;
          return (
            <button
              key={key}
              type="button"
              aria-label={`${dateLabel.format(date)}${count ? `, ${count} events` : ""}`}
              aria-pressed={selected === key}
              onClick={() => setSelected(key)}
              className="grid min-h-10 place-items-center rounded-lg pb-1 text-sm hover:bg-accent aria-pressed:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span>{index + 1}</span>
              {count > 0 && (
                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
              )}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        <h4 className="font-medium">{dateLabel.format(new Date(`${selected}T00:00:00.000Z`))}</h4>
        {events.length ? (
          <ul className="mt-1 grid gap-2">
            {events.map((event, index) => (
              <li key={index}>
                <span>{event.title}</span>
                {event.detail && <p className="text-sm text-muted-foreground">{event.detail}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No events on this date.</p>
        )}
      </div>
    </section>
  );
}
