import { describe, expect, it } from "vitest";
import { getMainNavigation, getPortalPath, getPortalViewFromPath, resolvePortalRoute } from "./navigation";

describe("main navigation authorization", () => {
  it("shows Server only to a site administrator", () => {
    const ordinaryUser = getMainNavigation({
      isSiteAdmin: false,
      permissions: ["academic.import"],
      canRegister: false,
      canEvaluate: false,
      canSeeResults: false
    });
    const administrator = getMainNavigation({
      isSiteAdmin: true,
      permissions: [],
      canRegister: false,
      canEvaluate: false,
      canSeeResults: false
    });

    expect(ordinaryUser.map((item) => item.view)).not.toContain("server-admin");
    expect(ordinaryUser.map((item) => item.label)).toContain("Administración académica");
    expect(administrator.map((item) => item.view)).toEqual(["home", "site-admin"]);
    expect(administrator.map((item) => item.label)).toContain("Administración");
  });

  it("maps portal views to stable, directly addressable paths", () => {
    expect(getPortalPath("student-work")).toBe("/student/work");
    expect(getPortalViewFromPath("/projects/evaluate")).toBe("evaluate");
    expect(getPortalViewFromPath("/not-a-section")).toBeNull();
  });

  it("distinguishes unknown and unauthorized routes", () => {
    expect(resolvePortalRoute("/admin/server", ["home"])).toEqual({ kind: "forbidden", view: "server-admin" });
    expect(resolvePortalRoute("/missing", ["home"])).toEqual({ kind: "not-found" });
    expect(resolvePortalRoute("/student/work", ["home", "student-work"])).toEqual({
      kind: "view",
      view: "student-work"
    });
  });
});
