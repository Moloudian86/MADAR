// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { SubjectGate, UNASSIGNED, categoryCards, gradeLines, onlineLines, useSubjectParam, videoLines } from "../src/components/panel/SubjectCards";

afterEach(cleanup);
const cats = { subjects: [{ id: 1, title: "ریاضی", total: 2, upcoming: 1, done: 1 }, { id: 2, title: "علوم", total: 0, upcoming: 0, done: 0 }], unassigned: 0 };

describe("categoryCards", () => {
  it("one card per real subject (also with 0 items), «بدون درس» only when some item has no subject", () => {
    expect(categoryCards(cats, videoLines).map((c) => [c.name, c.lines[0]])).toEqual([["ریاضی", "۲ فیلم"], ["علوم", "۰ فیلم"]]);
    expect(categoryCards({ ...cats, unassigned: 3 }, gradeLines).at(-1)).toMatchObject({ id: UNASSIGNED, name: "بدون درس" });
    expect(categoryCards(undefined, videoLines)).toEqual([]);
  });
  it("online cards show the number of classes and the upcoming / held ones", () => {
    const [m, s] = categoryCards(cats, onlineLines);
    expect(m.lines).toEqual(["۲ کلاس", "۱ پیش‌رو · ۱ برگزارشده"]);
    expect(s.lines).toEqual(["۰ کلاس"]);
  });
});

function Page({ initial = "/" }: { initial?: string }) {
  return <MemoryRouter initialEntries={[initial]}><Inner /></MemoryRouter>;
}
function Inner() {
  const [subject, setSubject] = useSubjectParam();
  const loc = useLocation();
  return <><span data-testid="l">{loc.search}</span><SubjectGate cards={categoryCards(cats, videoLines)} subject={subject} onSubject={setSubject}><p>محتوای درس</p></SubjectGate></>;
}

describe("SubjectGate (the homework-page pattern)", () => {
  it("shows the cards first, a click shows the content of that subject, and «همهٔ درس‌ها» goes back", () => {
    render(<Page />);
    expect(screen.queryByText("محتوای درس")).toBeNull();
    fireEvent.click(screen.getByText("ریاضی"));
    expect(screen.getByText("محتوای درس")).toBeTruthy();
    expect(screen.getByTestId("l").textContent).toBe("?subject=1");
    fireEvent.click(screen.getByText(/همهٔ درس‌ها/));
    expect(screen.queryByText("محتوای درس")).toBeNull();
    expect(screen.getByText("علوم")).toBeTruthy();
  });
  it("a subject with nothing in it is still a card (count 0); an unknown subject in the address falls back to the cards", () => {
    render(<Page initial="/?subject=99" />);
    expect(screen.getByText("۰ فیلم")).toBeTruthy();
    expect(screen.queryByText("محتوای درس")).toBeNull();
  });
});

describe("useSubjectParam", () => {
  it("keeps the subject (also the -1 sentinel) in the address and ignores junk", () => {
    function Probe() { const [s, set] = useSubjectParam(); return <><span data-testid="v">{String(s)}</span><button onClick={() => set(UNASSIGNED)}>x</button></>; }
    render(<MemoryRouter initialEntries={["/?subject=abc"]}><Probe /></MemoryRouter>);
    expect(screen.getByTestId("v").textContent).toBe("null");
    fireEvent.click(screen.getByText("x"));
    expect(screen.getByTestId("v").textContent).toBe("-1");
  });
});
