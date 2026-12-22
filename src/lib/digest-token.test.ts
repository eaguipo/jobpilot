import { describe, expect, it } from "vitest";
import { isUnsubscribeToken } from "./digest-token";

describe("isUnsubscribeToken", () => {
  it("accepts a UUID", () => {
    expect(isUnsubscribeToken("3f2b8c1e-9d4a-4e7b-8a61-0c5d2f9e7b34")).toBe(true);
    expect(isUnsubscribeToken("3F2B8C1E-9D4A-4E7B-8A61-0C5D2F9E7B34")).toBe(true);
  });
  it("rejects anything else", () => {
    for (const v of [undefined, null, 42, ["x"], "", "abc", "3f2b8c1e-9d4a-4e7b-8a61-0c5d2f9e7b3", "3f2b8c1e-9d4a-4e7b-8a61-0c5d2f9e7b34 ", "' or 1=1 --"]) {
      expect(isUnsubscribeToken(v)).toBe(false);
    }
  });
});
