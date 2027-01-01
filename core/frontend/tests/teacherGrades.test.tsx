// @vitest-environment jsdom
/**
 * Teacher «ثبت نمره» page: one save button, changed boxes only, Enter = next box, clearing = explicit delete, failures keep the typed values.
 * Run:  npx vitest run tests/teacherGrades.test.tsx
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/ui/Toast";
import TeacherGrades from "../src/pages/panel/teacher/TeacherGrades";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let sheet: any[]; let puts: any[]; let failWith: string | null; let delay: Promise<void> | null;

async function server(input: any, init?: any) {
  const url = new URL(String(input), "http://x"); const path = url.pathname.replace("/api/v1", ""); const method = init?.method ?? "GET";
  if (path === "/panel/teacher/classes") return json(200, { success: true, data: [{ id: 1, name: "اول الف", gradeLevel: 1, academicYear: "1405", studentCount: 2, isHomeroom: true, subjects: [{ id: 1, title: "ریاضی" }] }], meta: null });
  if (method === "GET" && path === "/panel/teacher/classes/1/grades") return json(200, { success: true, data: { mode: "NUMERIC", academicYear: "1405-1406", students: sheet }, meta: null });
  if (method === "PUT" && path === "/panel/teacher/grades/batch") {
    const body = JSON.parse(init.body); puts.push(body);
    if (delay) await delay;
    if (failWith) return json(500, { success: false, message: failWith });
    for (const c of body.changes) { const row = sheet.find((r) => r.studentId === c.studentId); if (c.score === null) delete row.scores[c.examType]; else row.scores[c.examType] = c.score; }
    return json(200, { success: true, data: { saved: body.changes.length, deleted: 0 }, message: "نمره‌ها ثبت شد", meta: null });
  }
  return json(404, { success: false, message: "nf" });
}
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/?subject=1"]}><ToastProvider><TeacherGrades /></ToastProvider></MemoryRouter></QueryClientProvider>);
const box = (type: string, name: string) => screen.getByLabelText(`${type} ${name}`) as HTMLInputElement;
const save = () => screen.getAllByRole("button", { name: /ثبت نمرات|در حال ثبت/ })[0] as HTMLButtonElement;

beforeEach(() => {
  sheet = [{ studentId: 1, firstName: "علی", lastName: "الف", scores: { QUIZ: 15 }, levels: {} }, { studentId: 2, firstName: "رضا", lastName: "ب", scores: {}, levels: {} }];
  puts = []; failWith = null; delay = null;
  vi.stubGlobal("fetch", vi.fn(server)); vi.stubGlobal("confirm", vi.fn(() => true));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("teacher grade entry", () => {
  it("nothing to save at first: the button is there but disabled, no request", async () => {
    mount(); await screen.findByDisplayValue("15");
    expect(save().disabled).toBe(true); expect(puts.length).toBe(0);
  });

  it("typing sends nothing; one click saves a NEW score, shows the confirmation and keeps the value", async () => {
    mount(); const u = userEvent.setup();
    await screen.findByDisplayValue("15");
    await u.type(box("آزمونک", "رضا ب"), "18.5");
    expect(puts.length).toBe(0);
    expect(save().disabled).toBe(false);
    await u.click(save());
    await waitFor(() => expect(puts.length).toBe(1));
    expect(puts[0]).toEqual({ classId: 1, subjectId: 1, term: 1, changes: [{ studentId: 2, examType: expect.any(String), score: 18.5, level: null }] });
    expect(await screen.findByText("نمره‌ها ثبت شد")).toBeTruthy();
    await waitFor(() => expect(save().disabled).toBe(true)); // nothing pending any more
  });

  it("several students at once, edit of an old score: ONLY the changed boxes are sent (the untouched 15 is not)", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.clear(quiz1); await u.type(quiz1, "17");
    const q = quiz1.dataset.col!;
    const second = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${q}"]`)][1];
    await u.type(second, "12");
    await u.click(save());
    await waitFor(() => expect(puts.length).toBe(1));
    expect(puts[0].changes).toEqual([{ studentId: 1, examType: q, score: 17, level: null }, { studentId: 2, examType: q, score: 12, level: null }]);
  });

  it("an empty box that never had a score is never sent; an unchanged value is never sent", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.click(quiz1); await u.type(quiz1, "{backspace}{backspace}"); await u.type(quiz1, "15"); // back to the same value
    expect(save().disabled).toBe(true);
  });

  it("clearing a saved score = a delete request, only after confirmation and the save click", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.clear(quiz1);
    expect(puts.length).toBe(0); // clearing alone deletes nothing
    expect(screen.getByText(/1 حذف|۱ حذف/)).toBeTruthy();
    (window.confirm as any).mockReturnValueOnce(false);
    await u.click(save()); expect(puts.length).toBe(0); expect(quiz1.value).toBe(""); // refused: still pending, still empty
    await u.click(save());
    await waitFor(() => expect(puts.length).toBe(1));
    expect(puts[0].changes).toEqual([{ studentId: 1, examType: quiz1.dataset.col, score: null, level: null }]);
  });

  it("Enter never submits: it moves to the same box of the next student", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    const next = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${quiz1.dataset.col}"]`)][1];
    await u.click(quiz1); await u.type(quiz1, "9{enter}");
    expect(puts.length).toBe(0);
    expect(document.activeElement).toBe(next);
    expect(quiz1.value).toBe("159"); // the typed value is still there
  });

  it("a server error keeps every typed value and shows the message; a retry then works", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.clear(quiz1); await u.type(quiz1, "16");
    failWith = "خطای سرور";
    await u.click(save());
    expect((await screen.findAllByText("خطای سرور")).length).toBeGreaterThan(0);
    expect(quiz1.value).toBe("16");
    expect(save().disabled).toBe(false);
    failWith = null; await u.click(save());
    await waitFor(() => expect(puts.length).toBe(2));
    expect(puts[1].changes[0].score).toBe(16);
  });

  it("while saving: the button says «در حال ثبت...», is disabled, and a double click sends ONE request", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.clear(quiz1); await u.type(quiz1, "14");
    let release!: () => void; delay = new Promise<void>((r) => { release = r; });
    await u.click(save());
    await waitFor(() => expect(save().textContent).toContain("در حال ثبت"));
    expect(save().disabled).toBe(true);
    fireEvent.click(save()); fireEvent.submit(save().closest("form")!);
    release();
    await waitFor(() => expect(save().textContent).toContain("ثبت نمرات"));
    expect(puts.length).toBe(1);
  });

  it("a value outside 0–20 is blocked in the page: no request, the box is marked", async () => {
    mount(); const u = userEvent.setup();
    const quiz1 = await screen.findByDisplayValue("15") as HTMLInputElement;
    await u.clear(quiz1); await u.type(quiz1, "25");
    await u.click(save());
    expect(puts.length).toBe(0);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(quiz1.className).toContain("red");
  });
});
