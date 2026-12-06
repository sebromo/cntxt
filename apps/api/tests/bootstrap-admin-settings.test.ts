import { describe, expect, it } from "vitest";
import { resolveBootstrapEmailDomain } from "../src/bootstrap-admin-settings";

describe("first administrator email domain bootstrap", () => {
  it("derives an exact initial domain when no policy is stored", () => {
    expect(resolveBootstrapEmailDomain("admin@faculty.example.org", [])).toBe("faculty.example.org");
  });

  it("keeps an existing explicit domain policy", () => {
    expect(resolveBootstrapEmailDomain("admin@partner.edu", ["example.org", "partner.edu"])).toBe(
      "example.org,partner.edu"
    );
    expect(() => resolveBootstrapEmailDomain("admin@other.example", ["example.org"])).toThrow(
      "configured email domain"
    );
  });

  it("rejects malformed or lookalike bootstrap addresses", () => {
    expect(() => resolveBootstrapEmailDomain("admin@faculty.example.org.attacker.test", ["example.org"])).toThrow();
    expect(() => resolveBootstrapEmailDomain("not-an-email", [])).toThrow("valid email address");
  });
});
