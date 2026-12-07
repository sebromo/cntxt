import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiClientError } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shared API request errors", () => {
  it.each([
    [401, "authentication"],
    [403, "authorization"],
    [422, "validation"],
    [500, "server"]
  ] as const)("classifies HTTP %i as %s", async (status, category) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "REQUEST_FAILED", message: "Synthetic API error." } }), {
          status,
          headers: { "content-type": "application/json" }
        })
      )
    );

    await expect(api.studentTeams()).rejects.toMatchObject({
      status,
      category,
      message: "Synthetic API error."
    });
  });

  it("reports network failures with an actionable common message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    await expect(api.studentTeams()).rejects.toMatchObject({
      status: 0,
      category: "network",
      message: "No fue posible conectar con el servidor. Verifica tu conexión e inténtalo de nuevo."
    });
  });

  it("does not convert an aborted request into a network failure", async () => {
    const abortError = new DOMException("The request was aborted.", "AbortError");
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));

    await expect(api.studentTeams(controller.signal)).rejects.toBe(abortError);
  });

  it("exposes a typed API client error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 403 })));

    const failure = api.adminAccess().catch((error: unknown) => error);
    await expect(failure).resolves.toBeInstanceOf(ApiClientError);
  });
});
