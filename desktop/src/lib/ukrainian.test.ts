import { describe, expect, it } from "vitest";
import { ukrainian } from "./ukrainian";

describe("ukrainian", () => {
  it("says what the core reports", () => {
    expect(ukrainian("curl is a dangerous command")).toBe("curl — небезпечна команда");
    expect(ukrainian("ssh, curl are dangerous commands; env hides the command it runs")).toBe(
      "ssh, curl — небезпечні команди; env приховує команду, яку запускає",
    );
    expect(ukrainian("name is required")).toBe("Введіть назву");
  });

  it("goes down a chain of causes", () => {
    expect(ukrainian("Request to the Kremo core failed: dial tcp 127.0.0.1:1: connection refused")).toBe("Ядро Kremo не відповіло: сервер не відповідає");
    expect(ukrainian("Failed after 3 attempts. Overloaded.")).toBe("Невдалих спроб: 3. Сервіс перевантажено.");
  });

  it("leaves what it does not know", () => {
    expect(ukrainian("ENOENT: something odd")).toBe("ENOENT: something odd");
  });
});
