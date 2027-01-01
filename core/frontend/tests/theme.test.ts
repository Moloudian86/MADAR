// @vitest-environment jsdom
/**
 * Theme system (stage 2): the product defaults must look EXACTLY like before, the owner's two colours must reach every shade,
 * and nothing but numbers may ever be written into the page.
 * Run:  npx vitest run tests/theme.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { accentShades, applyTheme, contrast, DEFAULT_THEME, LEGACY_ACCENT, LEGACY_PRIMARY, primaryShades, themeVariables } from "../src/lib/theme";
import type { Theme } from "../src/types";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const custom = (primary: string, accent: string): Theme => ({ version: 1, mode: "light", palette: { primary, accent }, customized: true });

describe("defaults", () => {
  it("default theme reproduces every legacy shade exactly", () => {
    const v = themeVariables(DEFAULT_THEME);
    for (const [k, hex] of Object.entries(LEGACY_PRIMARY)) expect(v[`--color-primary${k ? "-" + k : ""}`]).toBe(rgb(hex));
    for (const [k, hex] of Object.entries(LEGACY_ACCENT)) expect(v[`--color-accent${k ? "-" + k : ""}`]).toBe(rgb(hex));
  });
  it("styles/index.css :root holds the same defaults (first paint = default look)", () => {
    const css = fs.readFileSync(path.join(__dirname, "../src/styles/index.css"), "utf8");
    for (const [name, value] of Object.entries(themeVariables(DEFAULT_THEME))) expect(css).toContain(`${name}: ${value};`);
  });
  it("no theme / junk colours -> defaults", () => {
    expect(themeVariables(undefined)).toEqual(themeVariables(DEFAULT_THEME));
    expect(themeVariables(custom("red", "javascript:alert(1)"))).toEqual(themeVariables(DEFAULT_THEME));
  });
});

describe("custom colours", () => {
  it("base colours reach the variables; shades follow the base", () => {
    const v = themeVariables(custom("#0B6E4F", "#FB923C"));
    expect(v["--color-primary"]).toBe(rgb("#0B6E4F"));
    expect(v["--color-accent"]).toBe(rgb("#FB923C"));
    expect(v["--color-primary-deep"]).not.toBe(rgb(LEGACY_PRIMARY.deep));
  });
  it("shade order: deep is darker than primary, tint is lighter, accent-dark reads as text on white", () => {
    const p = primaryShades("#0B6E4F"), a = accentShades("#FB923C");
    expect(contrast(p.deep, "#FFFFFF")).toBeGreaterThan(contrast(p[""], "#FFFFFF"));
    expect(contrast(p.tint, "#FFFFFF")).toBeLessThan(1.3);
    expect(contrast(a.dark, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("only numbers are written into the page (no CSS can be injected)", () => {
    for (const val of Object.values(themeVariables(custom("#0B6E4F", "#FB923C")))) expect(val).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
  });
  it("applyTheme sets the CSS variables and the browser bar colour", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#1E3A8A" />';
    applyTheme(custom("#0B6E4F", "#FB923C"));
    expect(document.documentElement.style.getPropertyValue("--color-primary")).toBe(rgb("#0B6E4F"));
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#0B6E4F");
    applyTheme(DEFAULT_THEME);
    expect(document.documentElement.style.getPropertyValue("--color-primary")).toBe("30 58 138");
  });
});

describe("no brand colour left in the code", () => {
  it("components and CSS use tokens, not the product hex values", () => {
    const root = path.join(__dirname, "../src");
    const hits: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(tsx?|css)$/.test(e.name) && !/lib[\\/]theme\.ts$/.test(f)) { const t = fs.readFileSync(f, "utf8"); if (/#(1E3A8A|F59E0B|3B82F6|0f1f55|2547a8|172a6b|FCD34D|FDE68A|B45309)\b/i.test(t)) hits.push(path.relative(root, f)); } } };
    walk(root);
    expect(hits).toEqual([]);
  });
});
