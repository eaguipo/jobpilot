import { describe, expect, it } from "vitest";
import { nextSearch } from "./search-schedule";

const now = new Date("2026-12-27T12:00:00Z");

describe("nextSearch", () => {
  it("needs boards and target titles first", () => {
    expect(nextSearch({ boards: 0, hasTitles: true, lastFinishedAt: null }, now)).toEqual({ kind: "needs-setup" });
    expect(nextSearch({ boards: 2, hasTitles: false, lastFinishedAt: null }, now)).toEqual({ kind: "needs-setup" });
  });
  it("is soon when nothing has run yet or the last run is 12 hours old", () => {
    expect(nextSearch({ boards: 1, hasTitles: true, lastFinishedAt: null }, now)).toEqual({ kind: "soon" });
    expect(nextSearch({ boards: 1, hasTitles: true, lastFinishedAt: "2026-12-27T00:00:00Z" }, now)).toEqual({ kind: "soon" });
  });
  it("is 12 hours after the last run otherwise", () => {
    expect(nextSearch({ boards: 1, hasTitles: true, lastFinishedAt: "2026-12-27T06:30:00Z" }, now)).toEqual({ kind: "after", at: new Date("2026-12-27T18:30:00Z") });
  });
});
