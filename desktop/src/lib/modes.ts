// How much Kemchyk does on his own. The names on the wire are the core's.
import { Hand, ListChecks, ShieldOff, Sparkles, Zap, type LucideIcon } from "lucide-react";
import { tr } from "./i18n";
import type { PermissionMode } from "./types";

/** The planning mode is another agent, whatever the permissions are. */
export type WorkMode = PermissionMode | "plan";

export interface ModeInfo<Id extends WorkMode = PermissionMode> {
  id: Id;
  Icon: LucideIcon;
  name: string;
  hint: string;
}

export const modes = (): ModeInfo[] => [
  {
    id: "normal",
    Icon: Hand,
    name: tr("Request review", "Запит рев’ю"),
    hint: tr("Shows every edit and command first and waits for your yes.", "Спершу показує кожну правку й команду та чекає на вашу згоду."),
  },
  {
    id: "auto",
    Icon: Sparkles,
    name: tr("Auto", "Авто"),
    hint: tr(
      "Edits the project, builds and tests on his own. Asks before deleting, publishing, installing or leaving the project.",
      "Сам змінює проєкт, збирає й тестує його. Питає, перш ніж щось видалити, опублікувати, встановити чи вийти за межі проєкту.",
    ),
  },
  {
    id: "yolo",
    Icon: Zap,
    name: tr("Turbo", "Турбо"),
    hint: tr(
      "Never asks for permission, only when something is unclear. Dangerous system commands stay blocked.",
      "Взагалі не питає дозволу, лише уточнює, коли чогось не знає. Небезпечні системні команди заблоковано.",
    ),
  },
];

export const planMode = (): ModeInfo<"plan"> => ({
  id: "plan",
  Icon: ListChecks,
  name: tr("Plan", "План"),
  hint: tr(
    "Reads the project and writes a plan. Changes nothing until you agree.",
    "Вивчає проєкт і складає план. Нічого не змінює, доки ви не погодитеся.",
  ),
});

/** Offered in the settings alone: nothing is blocked there. */
export const fullAccess = (): ModeInfo => ({
  id: "sysadmin",
  Icon: ShieldOff,
  name: tr("Full access", "Повний доступ"),
  hint: tr(
    "Never asks and blocks nothing, not even commands that wipe a disk. For a virtual machine or a computer you can afford to lose.",
    "Нічого не питає і нічого не блокує, навіть команд, що стирають диск. Лише для віртуальної машини або комп’ютера, який не шкода.",
  ),
});

export const modeOf = (id: string | undefined): ModeInfo => [...modes(), fullAccess()].find((m) => m.id === id) ?? modes()[0];
