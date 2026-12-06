import { describe, expect, it } from "vitest";
import { isEmailInAllowedDomains, normalizeEmailDomains } from "../src/validation";

describe("email domain allowlist", () => {
  it("normalizes and matches exact domains from a comma-separated value or list", () => {
    expect(normalizeEmailDomains("@Example.edu, example.edu, OTHER.test ")).toEqual(["example.edu", "other.test"]);
    expect(isEmailInAllowedDomains("teacher@EXAMPLE.edu", "example.edu, other.test")).toBe(true);
    expect(isEmailInAllowedDomains("teacher@sub.example.edu", ["example.edu", "other.test"])).toBe(false);
    expect(isEmailInAllowedDomains("teacher@example.edu.attacker.test", "example.edu")).toBe(false);
    expect(isEmailInAllowedDomains("not-an-email", "example.edu")).toBe(false);
  });
});
