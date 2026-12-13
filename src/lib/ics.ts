import { isBefore, parseISO, startOfDay } from "date-fns";
import type { Plan, Task } from "@/lib/schemas";

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const folded: string[] = [];
  let current = "";
  let byteLength = 0;

  for (const character of line) {
    const characterLength = encoder.encode(character).length;
    if (byteLength + characterLength > 75) {
      folded.push(current);
      current = ` ${character}`;
      byteLength = 1 + characterLength;
    } else {
      current += character;
      byteLength += characterLength;
    }
  }
  folded.push(current);
  return folded.join("\r\n");
}

function dateStamp(date: string): string {
  return `${date.replace(/-/g, "")}T000000Z`;
}

function eventLines(
  uid: string,
  date: string,
  summary: string,
  description: string,
  stamp: string,
): string[] {
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(uid)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${date.replace(/-/g, "")}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    "END:VEVENT",
  ];
}

export function exportIcs(plan: Plan, programName: string): string {
  const stamp = dateStamp(plan.today);
  const eligibleTasks = plan.tasks.filter((task: Task) => {
    if (task.status !== "impossible") return true;
    return !isBefore(startOfDay(parseISO(task.start_by)), startOfDay(parseISO(plan.today)));
  });
  const events = eligibleTasks.flatMap((task) =>
    eventLines(
      `${task.id}@scholarpilot`,
      task.start_by,
      `${programName}: ${task.title}`,
      `${task.reason} Next step: ${task.action_hint} Estimate: ${task.lead_days} days.`,
      stamp,
    ),
  );
  events.push(
    ...eventLines(
      "deadline@scholarpilot",
      plan.deadline,
      `${programName}: Application deadline`,
      `Application deadline for ${programName}.`,
      stamp,
    ),
  );

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ScholarPilot//Deadline Planner//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
