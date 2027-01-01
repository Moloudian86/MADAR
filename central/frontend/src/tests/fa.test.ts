import { describe, expect, it } from "vitest";
import { daysLeftText, faDate, faDateTime, faNumber } from "../lib/fa";

describe("Persian formatting", () => {
  it("numbers use Persian digits", () => expect(faNumber(1234)).toBe("۱٬۲۳۴"));
  it("dates are Jalali: 2026-12-22 is 1 Dey 1405", () => { expect(faDate("2026-12-22")).toBe("۱ دی ۱۴۰۵"); expect(faDate("2027-03-21")).toBe("۱ فروردین ۱۴۰۶"); });
  it("empty or broken dates show a dash", () => { expect(faDate(null)).toBe("—"); expect(faDate("nope")).toBe("—"); expect(faDateTime(undefined)).toBe("—"); });
  it("date and time includes the hour", () => expect(faDateTime("2026-12-22T10:30:00Z")).toMatch(/۱۴۰۵/));
  it("days left text: future, today, past", () => { expect(daysLeftText(5)).toBe("۵ روز مانده"); expect(daysLeftText(0)).toBe("امروز آخرین روز است"); expect(daysLeftText(-3)).toBe("۳ روز پیش به پایان رسیده"); });
});
