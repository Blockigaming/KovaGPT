import type { ChartSpec } from "./chat-chart-utils";

export const PROJECT_CHART_TYPES = ["pert", "critical-path", "customer-journey"] as const;
export type ProjectChartType = (typeof PROJECT_CHART_TYPES)[number];
export const isProjectChart = (type: string): type is ProjectChartType =>
  (PROJECT_CHART_TYPES as readonly string[]).includes(type);

type Task = {
  id: string;
  name: string;
  predecessors: string[];
  duration: number;
  start: number;
  finish: number;
  latestFinish: number;
  depth: number;
};

const durationValue = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e12;

export function projectSchedule(spec: ChartSpec) {
  if (spec.data.length < 1 || spec.data.length > 40) return null;
  const items = new Map<string, Task>();
  for (const row of spec.data) {
    const id = row.id;
    const name = row[spec.xKey ?? "name"];
    if (
      typeof id !== "string" ||
      !id.trim() ||
      id.length > 80 ||
      items.has(id) ||
      typeof name !== "string" ||
      !name.trim() ||
      (row.dependsOn !== undefined && typeof row.dependsOn !== "string")
    )
      return null;
    let duration = row.duration;
    if (spec.type === "pert") {
      const { optimistic, likely, pessimistic } = row;
      if (
        !durationValue(optimistic) ||
        !durationValue(likely) ||
        !durationValue(pessimistic) ||
        optimistic > likely ||
        likely > pessimistic
      )
        return null;
      duration = (optimistic + 4 * likely + pessimistic) / 6;
    }
    if (!durationValue(duration)) return null;
    const predecessors = [
      ...new Set(
        typeof row.dependsOn === "string"
          ? row.dependsOn
              .split("|")
              .map((entry) => entry.trim())
              .filter(Boolean)
          : [],
      ),
    ];
    items.set(id, {
      id,
      name,
      predecessors,
      duration,
      start: 0,
      finish: 0,
      latestFinish: 0,
      depth: 0,
    });
  }

  const ordered: Task[] = [];
  const placed = new Set<string>();
  const successors = new Map<string, Task[]>();
  for (const task of items.values()) {
    for (const id of task.predecessors) {
      if (!items.has(id)) return null;
      const list = successors.get(id) ?? [];
      list.push(task);
      successors.set(id, list);
    }
  }
  while (ordered.length < items.size) {
    const ready = [...items.values()].filter(
      (task) => !placed.has(task.id) && task.predecessors.every((id) => placed.has(id)),
    );
    if (!ready.length) return null;
    for (const task of ready) {
      for (const id of task.predecessors) {
        const dependency = items.get(id)!;
        task.start = Math.max(task.start, dependency.finish);
        task.depth = Math.max(task.depth, dependency.depth + 1);
      }
      task.finish = task.start + task.duration;
      placed.add(task.id);
      ordered.push(task);
    }
  }
  const duration = Math.max(...ordered.map((task) => task.finish));
  for (const task of [...ordered].reverse()) {
    const next = successors.get(task.id);
    task.latestFinish = next
      ? Math.min(...next.map((successor) => successor.latestFinish - successor.duration))
      : duration;
  }
  return {
    duration,
    tasks: ordered.map((task) => {
      const slack = Math.max(0, task.latestFinish - task.finish);
      return { ...task, slack, critical: slack < Math.max(1, duration) * Number.EPSILON * 40 };
    }),
  };
}

export function journeyStages(spec: ChartSpec) {
  if (spec.data.length < 2 || spec.data.length > 20) return null;
  const titleKey = spec.xKey ?? "name";
  const scoreKey = spec.keys?.[0] ?? "value";
  const stages = [];
  for (const row of spec.data) {
    const name = row[titleKey];
    const score = row[scoreKey];
    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof score !== "number" ||
      !Number.isFinite(score) ||
      Math.abs(score) > 1e12
    )
      return null;
    stages.push({ name, score, details: typeof row.details === "string" ? row.details : "" });
  }
  return stages;
}
