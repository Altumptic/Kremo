import { describe, expect, it } from "vitest";
import { fileRef, looksLikeFile, namedMedia, readableLinks, sizeOf } from "./media";

describe("fileRef", () => {
  it("reads paths and file addresses", () => {
    for (const [href, path, line] of [
      ["C:\\Users\\Me\\a.png", "C:\\Users\\Me\\a.png", 0],
      ["C:%5CUsers%5CMy%20pics%5Ca.png", "C:\\Users\\My pics\\a.png", 0],
      ["file:///C:/My%20pics/a.png", "C:/My pics/a.png", 0],
      ["file://localhost/home/me/a.png", "/home/me/a.png", 0],
      ["src/app.go:42", "src/app.go", 42],
      ["src/app.go:42:7", "src/app.go", 42],
      ["src/app.go#L10-L20", "src/app.go", 10],
      ["C:/a.go:3", "C:/a.go", 3],
      ["100%.png", "100%.png", 0],
    ] as const) {
      expect(fileRef(href), href).toEqual({ path, line });
    }
  });
  it("leaves the rest alone, network shares too", () => {
    for (const href of ["https://a.com/x.png", "mailto:a@b.c", "#part", "", "//host/x.png", "\\\\host\\x.png", "file://host/x.png", "javascript:alert(1)", "data:image/png;base64,x"]) {
      expect(fileRef(href), href).toBeNull();
    }
  });
});

it("tells paths from other code", () => {
  for (const code of ["C:\\Users\\Me\\my pics\\a.png", "~/a", "src/main.go:12", "README.md", "./x/y.ts"]) expect(looksLikeFile(code), code).toBe(true);
  for (const code of ["npm run dev", "foo.bar()", "a = b.c", "https://a.com/x.png", "*.png", "x", "{a}/b.go"]) expect(looksLikeFile(code), code).toBe(false);
});

describe("readableLinks", () => {
  it("keeps spaces, brackets and backslashes of a path", () => {
    expect(readableLinks("![a](C:\\My pics\\_a (1).png) і [b](file:///C:/x y.png \"t\")")).toBe(
      "![a](<C:/My pics/_a (1).png>) і [b](<file:///C:/x y.png>)",
    );
    expect(readableLinks("![a](<C:/a b.png>)")).toBe("![a](<C:/a b.png>)");
  });
  it("does not touch code and the web", () => {
    for (const text of ["`![a](C:\\x y.png)`", "```\n[a](C:\\x y.png)\n```", "[a](https://a.com/x)", "[a](b.png)", "[a](//host/x y.png)"]) {
      expect(readableLinks(text)).toBe(text);
    }
  });
});

describe("namedMedia", () => {
  it("finds what was only mentioned", () => {
    expect(namedMedia("Зберіг у `C:\\My pics\\a.png`, також [відео](D:/v.mp4) та /tmp/s.mp3.")).toEqual(["D:/v.mp4", "C:\\My pics\\a.png", "/tmp/s.mp3"]);
  });
  it("names a file once, and none that is shown, remote or relative", () => {
    expect(namedMedia("![a](C:\\a.png) `c:/A.png` https://x.com/b.png `icons/c.png` //host/d.png `D:\\e.png` D:\\e.png")).toEqual(["D:\\e.png"]);
    expect(namedMedia("```\nC:\\a.png\n```")).toEqual([]);
  });
});

it("writes sizes", () => {
  expect([12, 1500, 24_000_000, 3_200_000_000].map(sizeOf)).toEqual(["12 B", "1.5 KB", "24 MB", "3.2 GB"]);
});
