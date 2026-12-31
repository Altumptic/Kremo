import { say } from "./ukrainian";

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return say(e.message);
  if (typeof e === "string") return say(e);
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
