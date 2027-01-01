// What a slash at the start of a message offers.
import React, { useEffect, useMemo, useState } from "react";
import { BookOpen, FilePlus2, ListChecks, Plug, Plus, Scissors, SquareSlash, Undo2 } from "lucide-react";
import { api } from "./api";
import { tr } from "./i18n";
import { fillArguments } from "./slash";
import { STRATA, strataHint, strataNumber } from "./strata";
import { skillText } from "./ukrainian";
import { StrataMark } from "../components/StrataPicker";
import { useKremo } from "../state/KremoStore";
import type { CommandArgument, CustomCommand, McpPrompt, SkillInfo } from "./types";

export interface SlashCommand {
  /** What follows the slash. */
  name: string;
  hint: string;
  icon: React.ReactNode;
  args?: CommandArgument[];
  run: (values: Record<string, string>) => void;
}

interface Actions {
  ask: (text: string) => void;
  attachSkill: (skill: SkillInfo) => void;
  rollback: () => void;
  fail: (e: unknown) => void;
}

/** Ids are "user:folder:name"; the first part only says whose it is. */
export const commandName = (id: string): string => id.replace(/^(user|project):/, "");

/** Null typed: nothing is being chosen, so nothing is read either. */
export function useCommands(typed: string | null, actions: Actions): SlashCommand[] {
  const { workspaceId, selectSession, setWorkMode, setOption, strata, compact, sessionId, chat } = useKremo();
  const [custom, setCustom] = useState<CustomCommand[]>([]);
  const [prompts, setPrompts] = useState<McpPrompt[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const choosing = typed !== null;

  useEffect(() => {
    if (!choosing || !workspaceId) return;
    let over = false;
    const read = <T,>(from: Promise<T[] | null>, to: (list: T[]) => void) =>
      from.then((list) => !over && to(list ?? []), () => undefined);
    void read(api.listCommands(workspaceId), setCustom);
    void read(api.mcpPrompts(workspaceId), setPrompts);
    void read(api.listSkills(workspaceId), setSkills);
    return () => {
      over = true;
    };
  }, [choosing, workspaceId]);

  const started = Boolean(chat.messages[sessionId]?.length);

  return useMemo(() => {
    if (typed === null) return [];
    const { ask, attachSkill, rollback, fail } = actions;
    const all: SlashCommand[] = [
      { name: "new", hint: tr("Start a new chat", "Почати новий чат"), icon: <Plus size={14} />, run: () => selectSession("") },
      { name: "plan", hint: tr("Plan first, change nothing", "Спершу скласти план, нічого не змінюючи"), icon: <ListChecks size={14} />, run: () => void setWorkMode("plan") },
      ...STRATA.map((level) => ({
        name: level,
        hint: `${strataNumber(level)}: ${strataHint(level)}`,
        icon: <StrataMark level={level} size={14} />,
        run: () => void setOption("strata", level),
      })),
      ...(strata?.level
        ? [{ name: "strata-off", hint: tr("Work without a Strata level", "Працювати без рівня Strata"), icon: <StrataMark size={14} />, run: () => void setOption("strata", "off") }]
        : []),
      ...(started
        ? [
            { name: "undo", hint: tr("Roll back the last step: files, messages or both", "Відкотити останній крок: файли, повідомлення або все"), icon: <Undo2 size={14} />, run: rollback },
            { name: "compact", hint: tr("Turn the older part of the chat into a summary", "Стиснути старішу частину чату до підсумку"), icon: <Scissors size={14} />, run: () => void compact() },
          ]
        : []),
      {
        name: "init",
        hint: tr("Describe the project in AGENTS.md for Kemchyk", "Описати проєкт для Кемчика у файлі AGENTS.md"),
        icon: <FilePlus2 size={14} />,
        run: () =>
          void api.initPrompt(workspaceId).then(({ prompt }) => {
            ask(prompt);
            return api.projectInitialized(workspaceId);
          }).catch(fail),
      },
      ...custom.map((c) => ({
        name: commandName(c.id),
        hint: c.id.startsWith("agent:")
          ? tr("Hand a task to your helper", "Доручити завдання вашому помічнику")
          : c.content.trim().split("\n")[0].replace(/^#+\s*/, ""),
        icon: <SquareSlash size={14} />,
        args: c.arguments ?? [],
        run: (values: Record<string, string>) => ask(fillArguments(c.content, c.arguments ?? [], values)),
      })),
      ...prompts.map((p) => ({
        name: p.id,
        hint: p.title || p.description || "",
        icon: <Plug size={14} />,
        args: p.arguments ?? [],
        run: (values: Record<string, string>) => void api.mcpPrompt(workspaceId, p, values).then((r) => ask(r.prompt)).catch(fail),
      })),
      ...skills.map((s) => ({
        name: s.name,
        hint: skillText(s.name, s.description),
        icon: <BookOpen size={14} />,
        run: () => attachSkill(s),
      })),
    ];
    // What starts with it first, then what has it anywhere.
    const at = (c: SlashCommand) => c.name.toLowerCase().indexOf(typed);
    return all.filter((c) => at(c) >= 0).sort((a, b) => Number(at(a) > 0) - Number(at(b) > 0));
  }, [typed, custom, prompts, skills, started, workspaceId, actions, selectSession, setWorkMode, setOption, strata, compact]);
}
