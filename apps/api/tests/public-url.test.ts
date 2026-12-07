import { afterEach, describe, expect, it, vi } from "vitest";
import { initialPublicUrlConfiguration, resolvePublicUrlConfiguration } from "../src/public-url";

afterEach(() => vi.unstubAllEnvs());

describe("canonical public URL configuration", () => {
  it("normalizes the URL and derives its browser origin", () => {
    expect(resolvePublicUrlConfiguration("https://cntxt.example.test/")).toEqual({
      publicURL: "https://cntxt.example.test",
      origin: "https://cntxt.example.test"
    });
  });

  it("permits HTTP only for loopback installations", () => {
    expect(resolvePublicUrlConfiguration("http://localhost:8080").origin).toBe("http://localhost:8080");
    expect(() => resolvePublicUrlConfiguration("http://cntxt.example.test")).toThrow(/HTTPS/);
  });

  it.each([
    "relative/path",
    "https://user:pass@example.test",
    "https://example.test/path",
    "https://example.test/?x=1"
  ])("rejects a non-canonical URL: %s", (value) => {
    expect(() => resolvePublicUrlConfiguration(value)).toThrow(/PUBLIC_URL/);
  });

  it("prefers PUBLIC_URL and otherwise retains the legacy URL/origin configuration", () => {
    vi.stubEnv("PUBLIC_URL", "https://public.example.test");
    vi.stubEnv("BETTER_AUTH_URL", "https://legacy-auth.example.test");
    vi.stubEnv("ALLOWED_ORIGIN", "https://legacy-web.example.test");
    expect(initialPublicUrlConfiguration()).toEqual({
      publicURL: "https://public.example.test",
      origin: "https://public.example.test"
    });

    vi.stubEnv("PUBLIC_URL", "");
    expect(initialPublicUrlConfiguration()).toEqual({
      publicURL: "https://legacy-auth.example.test",
      origin: "https://legacy-web.example.test"
    });
  });
});
