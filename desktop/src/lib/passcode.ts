// What the core says about a passcode, in words for the person.
import { ApiError } from "./api";
import { errorMessage } from "./errors";
import { tr } from "./i18n";

export const PASSCODE_MIN = 4;

export function passcodeError(e: unknown): string {
  const status = e instanceof ApiError ? e.status : 0;
  if (status === 403) return tr("Wrong passcode.", "Неправильний код.");
  if (status === 429) {
    const wait = /(\d+) s/.exec(errorMessage(e))?.[1];
    return wait
      ? tr(`Too many attempts. Try again in ${wait} s.`, `Забагато спроб. Спробуйте за ${wait} с.`)
      : tr("Too many attempts. Wait a little.", "Забагато спроб. Трохи зачекайте.");
  }
  if (status === 400) {
    return tr(`Use at least ${PASSCODE_MIN} characters.`, `Потрібно щонайменше ${PASSCODE_MIN} символи.`);
  }
  return errorMessage(e);
}
