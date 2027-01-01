// @vitest-environment jsdom
/**
 * School identity (brand): every displayed school name / logo comes from GET /brand, never from the code.
 * Run:  npx vitest run tests/brand.test.tsx
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Logo } from "../src/components/Logo";
import { BrandProvider } from "../src/hooks/useBrand";
import { usePageTitle } from "../src/hooks/usePageTitle";

const brand = (school: Record<string, unknown>) => ({ product: { name: "MADAR" }, school: { schoolType: null, logoUrl: null, configured: true, ...school } });
const SCHOOL_A = brand({ name: "مدرسه الف", shortName: "الف", schoolType: "دبستان", displayName: "دبستان الف" });
const OTHER = brand({ name: "دبستان نمونه", shortName: "نمونه", displayName: "نمونه", logoUrl: "/uploads/logo.png" });
const EXTERNAL = brand({ name: "دبستان خارجی", shortName: "خارجی", displayName: "خارجی", logoUrl: "https://evil.example/p.png" });

const calls: string[] = [];
function stubBrand(answer: unknown, ok = true) {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: RequestInfo | URL) => {
    calls.push(String(u));
    return { ok, status: ok ? 200 : 500, json: async () => (ok ? { success: true, data: answer } : { success: false, message: "x" }) } as Response;
  }));
}
function Page() { usePageTitle("اخبار"); return <Logo />; }
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BrandProvider><Page /></BrandProvider></QueryClientProvider>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.title = ""; });

describe("school brand", () => {
  it("shows the school's own short name, type line and tab title from the backend", async () => {
    stubBrand(SCHOOL_A); mount();
    expect(await screen.findByText("الف")).toBeTruthy();
    expect(screen.getByText("دبستان")).toBeTruthy();
    await waitFor(() => expect(document.title).toBe("اخبار | دبستان الف"));
    expect(calls).toEqual(["/api/v1/brand"]);
  });

  it("another school: its own name and logo picture, nothing of the other school", async () => {
    stubBrand(OTHER); const { container } = mount();
    expect(await screen.findByText("نمونه")).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/uploads/logo.png");
    expect(container.textContent).not.toContain("الف");
    expect(screen.queryByText("دبستان")).toBeNull();
    await waitFor(() => expect(document.title).toBe("اخبار | نمونه"));
  });

  it("if the server cannot answer, the neutral product name is shown (never a school name)", async () => {
    stubBrand(null, false); const { container } = mount();
    expect(await screen.findByText("MADAR", {}, { timeout: 5000 })).toBeTruthy(); // the provider retries once before giving up
    expect(container.textContent).not.toContain("الف");
  });

  it("a logo that cannot be loaded falls back to the default mark (and the school name stays)", async () => {
    stubBrand(OTHER); const { container } = mount();
    await screen.findByText("نمونه");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/uploads/logo.png");
    fireEvent.error(img);
    await waitFor(() => expect(container.querySelector("img")).toBeNull());
    expect(container.querySelector("svg")).toBeTruthy();
    expect(screen.getByText("نمونه")).toBeTruthy();
  });

  it("an outside logo address is never loaded, even if the server sent one", async () => {
    stubBrand(EXTERNAL); const { container } = mount();
    expect(await screen.findByText("خارجی")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("the product name MADAR is never shown while a school name is available", async () => {
    stubBrand(SCHOOL_A); const { container } = mount();
    await screen.findByText("الف");
    expect(container.textContent).not.toContain("MADAR");
  });

  it("without a provider nothing is requested and nothing crashes (empty texts)", () => {
    stubBrand(SCHOOL_A);
    const { container } = render(<Logo />);
    expect(container.querySelector("svg")).toBeTruthy();
    expect(calls).toEqual([]);
  });
});
