import { describe, expect, it } from "vitest";
import {
  academicIdentityCoordinates,
  isAcademicEntity,
  normalizeAcademicPage,
  validateAcademicOverrideFields,
  validateAcademicOverrideRemoval,
  validateAcademicOverrideValue,
  validateAcademicRecordCreation
} from "../src/domain/academic-admin/policy";

describe("academic administration policy", () => {
  it("accepts only the supported academic entity names", () => {
    expect(isAcademicEntity("teacher")).toBe(true);
    expect(isAcademicEntity("teacher_links")).toBe(false);
  });

  it("normalizes creation fields and validates email and enrollment status", () => {
    expect(
      validateAcademicRecordCreation(
        "teacher",
        { teacher_id: " T-1 " },
        { first_name: " Ada ", institutional_email: "ada@example.test" }
      )
    ).toEqual({
      entity: "teacher",
      key: { teacher_id: "T-1" },
      fields: { first_name: "Ada", institutional_email: "ada@example.test" }
    });
    expect(() =>
      validateAcademicRecordCreation("student", { student_id: "S-1" }, { institutional_email: "INVALID" })
    ).toThrow(expect.objectContaining({ code: "INVALID_EMAIL" }));
    expect(() =>
      validateAcademicRecordCreation("enrollment", { period_id: "P", group_id: "G", student_id: "S" }, {})
    ).toThrow(expect.objectContaining({ code: "INVALID_ENROLLMENT_STATUS" }));
  });

  it("restricts overrides to editable fields and enforces field-specific rules", () => {
    expect(validateAcademicOverrideFields("teacher", { first_name: " Ada " })).toEqual([["first_name", "Ada"]]);
    expect(() => validateAcademicOverrideFields("course", { internal_code: "X" })).toThrow(
      expect.objectContaining({ code: "INVALID_FIELDS" })
    );
    expect(() => validateAcademicOverrideFields("student", {})).toThrow(
      expect.objectContaining({ code: "EMPTY_UPDATE" })
    );
    expect(() => validateAcademicOverrideValue("student", "institutional_email", "INVALID")).toThrow(
      expect.objectContaining({ code: "INVALID_EMAIL" })
    );
    expect(() => validateAcademicOverrideValue("enrollment", "course_status", "unknown")).toThrow(
      expect.objectContaining({ code: "INVALID_ENROLLMENT_STATUS" })
    );
    expect(() => validateAcademicOverrideRemoval("group", "course_code")).toThrow(
      expect.objectContaining({ code: "INVALID_FIELDS" })
    );
  });

  it("preserves established pagination bounds and provider identity values", () => {
    expect(normalizeAcademicPage(1000, -5)).toEqual({ limit: 100, offset: 0 });
    expect(normalizeAcademicPage(Number.NaN, 2_000_000)).toEqual({ limit: 50, offset: 1_000_000 });
    expect(academicIdentityCoordinates("google", "google-subject", "user-1")).toEqual({
      providerIssuer: "https://accounts.google.com",
      providerSubject: "google-subject"
    });
    expect(academicIdentityCoordinates("credential", "ignored", "user-1")).toEqual({
      providerIssuer: "urn:cntxt:better-auth",
      providerSubject: "user-1"
    });
  });
});
