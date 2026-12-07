import { describe, expect, it } from "vitest";
import { SITE_PERMISSIONS } from "../src/contracts";
import { isEmailInAllowedDomains, normalizeEmailDomains } from "../src/validation";

describe("shared API contracts", () => {
  it("defines unique site permissions", () => {
    expect(new Set(SITE_PERMISSIONS).size).toBe(SITE_PERMISSIONS.length);
    expect(SITE_PERMISSIONS).toEqual([
      "academic.import",
      "academic.manage",
      "project.register",
      "project.evaluate",
      "results.view_assigned",
      "results.view_own",
      "results.view_all",
      "team.submit",
      "team.choose",
      "guest.summary"
    ]);
  });
});

describe("email domain allowlist", () => {
  it("normalizes and matches exact domains from a comma-separated value or list", () => {
    expect(normalizeEmailDomains("@Example.edu, example.edu, OTHER.test ")).toEqual(["example.edu", "other.test"]);
    expect(isEmailInAllowedDomains("teacher@EXAMPLE.edu", "example.edu, other.test")).toBe(true);
    expect(isEmailInAllowedDomains("teacher@sub.example.edu", ["example.edu", "other.test"])).toBe(false);
    expect(isEmailInAllowedDomains("teacher@example.edu.attacker.test", "example.edu")).toBe(false);
    expect(isEmailInAllowedDomains("not-an-email", "example.edu")).toBe(false);
  });
});
