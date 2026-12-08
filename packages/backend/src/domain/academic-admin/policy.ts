export type AcademicEntity = "teacher" | "student" | "course" | "group" | "enrollment";
export type AcademicEntityKey = Record<string, string>;
export type AcademicFields = Record<string, string>;
export type AcademicRecord = {
  entity: AcademicEntity;
  key: AcademicEntityKey;
  fields: AcademicFields;
};

const entities = new Set<AcademicEntity>(["teacher", "student", "course", "group", "enrollment"]);
const allowedFields: Record<AcademicEntity, Set<string>> = {
  teacher: new Set(["first_name", "last_name", "institutional_email"]),
  student: new Set(["first_name", "last_name", "institutional_email"]),
  course: new Set(["course_name", "course_alias"]),
  group: new Set(["teacher_id", "schedule", "shift"]),
  enrollment: new Set(["course_status"])
};

export class AcademicAdminValidationError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AcademicAdminValidationError";
  }
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export const isAcademicEntity = (value: string): value is AcademicEntity => entities.has(value as AcademicEntity);

const requireKey = (key: AcademicEntityKey, name: string): string => {
  const value = text(key[name]);
  if (!value || value.length > 200) {
    throw new AcademicAdminValidationError(
      "INVALID_ENTITY_KEY",
      `La clave ${name} es obligatoria y no puede superar 200 caracteres.`
    );
  }
  return value;
};

export const academicKeyForAudit = (entity: AcademicEntity, key: AcademicEntityKey): AcademicEntityKey => {
  switch (entity) {
    case "teacher":
      return { teacher_id: requireKey(key, "teacher_id") };
    case "student":
      return { student_id: requireKey(key, "student_id") };
    case "course":
      return { course_code: requireKey(key, "course_code") };
    case "group":
      return { period_id: requireKey(key, "period_id"), group_id: requireKey(key, "group_id") };
    case "enrollment":
      return {
        period_id: requireKey(key, "period_id"),
        group_id: requireKey(key, "group_id"),
        student_id: requireKey(key, "student_id")
      };
  }
};

const validateEmail = (value: string): void => {
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new AcademicAdminValidationError("INVALID_EMAIL", "El correo institucional no tiene un formato válido.");
  }
  if (value && value !== value.toLowerCase()) {
    throw new AcademicAdminValidationError(
      "INVALID_EMAIL",
      "Guarda el correo institucional normalizado en minúsculas."
    );
  }
};

export const validateAcademicRecordCreation = (
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fields: AcademicFields
): AcademicRecord => {
  const auditKey = academicKeyForAudit(entity, key);
  const normalizedFields = Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, text(value)]));
  if (entity === "teacher" || entity === "student") validateEmail(normalizedFields.institutional_email ?? "");
  if (entity === "group") {
    requireKey(normalizedFields, "course_code");
    requireKey(normalizedFields, "group_number");
  }
  if (
    entity === "enrollment" &&
    normalizedFields.course_status !== "matriculada" &&
    normalizedFields.course_status !== "cancelada"
  ) {
    throw new AcademicAdminValidationError("INVALID_ENROLLMENT_STATUS", "El estado debe ser matriculada o cancelada.");
  }
  return { entity, key: auditKey, fields: normalizedFields };
};

export const validateAcademicOverrideFields = (
  entity: AcademicEntity,
  fields: AcademicFields
): Array<[string, string]> => {
  const entries = Object.entries(fields);
  if (!entries.length) {
    throw new AcademicAdminValidationError("EMPTY_UPDATE", "Indica al menos un campo que quieras cambiar.");
  }
  if (
    entries.some(
      ([fieldName, value]) => !allowedFields[entity].has(fieldName) || typeof value !== "string" || value.length > 1000
    )
  ) {
    throw new AcademicAdminValidationError("INVALID_FIELDS", "Los campos o valores enviados no están permitidos.");
  }
  return entries.map(([fieldName, value]) => [fieldName, value.trim()]);
};

export const validateAcademicOverrideValue = (entity: AcademicEntity, fieldName: string, value: string): void => {
  if ((entity === "teacher" || entity === "student") && fieldName === "institutional_email") validateEmail(value);
  if (entity === "enrollment" && fieldName === "course_status" && value !== "matriculada" && value !== "cancelada") {
    throw new AcademicAdminValidationError("INVALID_ENROLLMENT_STATUS", "El estado debe ser matriculada o cancelada.");
  }
};

export const validateAcademicOverrideRemoval = (entity: AcademicEntity, fieldName: string): void => {
  if (!allowedFields[entity].has(fieldName)) {
    throw new AcademicAdminValidationError("INVALID_FIELDS", "El campo no permite correcciones locales.");
  }
};

export const normalizeAcademicPage = (limit: number, offset: number) => ({
  limit: Math.min(Math.max(Number.isInteger(limit) ? limit : 50, 1), 100),
  offset: Math.min(Math.max(Number.isInteger(offset) ? offset : 0, 0), 1_000_000)
});

export const academicIdentityCoordinates = (
  providerId: string,
  providerSubject: string,
  authUserId: string
): { providerIssuer: string; providerSubject: string } => ({
  providerIssuer: providerId === "google" ? "https://accounts.google.com" : "urn:cntxt:better-auth",
  providerSubject: providerId === "google" ? providerSubject : authUserId
});

export const academicAdminPage = (limit: number, offset: number) => ({
  limit: Math.min(Math.max(limit, 1), 100),
  offset: Math.max(offset, 0)
});
