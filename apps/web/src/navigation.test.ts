import { describe, expect, it } from "vitest";
import { getMainNavigation } from "./navigation";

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
    expect(administrator.map((item) => item.view)).toContain("server-admin");
    expect(administrator.map((item) => item.view)).toContain("site-admin");
  });
});
