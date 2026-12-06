import { describe, expect, it } from "vitest";
import { getAcademicAdminTabs, getInitialAcademicAdminTab } from "./academic-admin-model";

describe("academic administration access", () => {
  it("limits academic features to the permissions granted", () => {
    expect(getAcademicAdminTabs(false, ["academic.import"])).toEqual(["imports"]);
    expect(getAcademicAdminTabs(false, ["academic.manage"])).toEqual(["records"]);
    expect(getAcademicAdminTabs(false, [])).toEqual([]);
  });

  it("gives site administrators both features and selects the available default", () => {
    expect(getAcademicAdminTabs(true, [])).toEqual(["imports", "records"]);
    expect(getInitialAcademicAdminTab(true, [])).toBe("imports");
    expect(getInitialAcademicAdminTab(false, ["academic.import"])).toBe("imports");
    expect(getInitialAcademicAdminTab(false, ["academic.manage"])).toBe("records");
  });
});
