import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "..");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : /\.(tsx?|css)$/.test(d.name) ? [path.join(dir, d.name)] : []));
const program = files(src).filter((f) => !f.includes(`${path.sep}tests${path.sep}`));
const read = (f: string) => fs.readFileSync(f, "utf8");

describe("the website's safety rules (static checks of the program code)", () => {
  it("the login token is never stored in the browser (no localStorage / sessionStorage / document.cookie)", () => {
    expect(program.filter((f) => /localStorage|sessionStorage|document\.cookie/.test(read(f)))).toEqual([]);
  });
  it("every request goes through lib/api.ts (the only file that calls fetch)", () => {
    expect(program.filter((f) => /\bfetch\(/.test(read(f))).map((f) => path.basename(f))).toEqual(["api.ts"]);
  });
  it("no built-in account: no default username or password in the code", () => {
    expect(program.filter((f) => /(password|username)\s*[:=]\s*["'][^"']+["']/i.test(read(f)) && !/useState\(""\)/.test(read(f)))).toEqual([]);
  });
  it("it does not talk to a MADAR School: no school API path, cookie name or school name", () => {
    expect(program.filter((f) => /\/panel\/|farhang|\/school-info|\/brand\b/i.test(read(f)))).toEqual([]);
  });
  it("no raw HTML injection and no eval", () => {
    expect(program.filter((f) => /dangerouslySetInnerHTML|\beval\(|new Function\(/.test(read(f)))).toEqual([]);
  });
  it("activation codes are only handled in the one component that shows them once", () => {
    expect(program.filter((f) => /MADAR-/.test(read(f)) && !f.endsWith("CodesTab.tsx")).map((f) => path.basename(f))).toEqual([]);
  });
});
