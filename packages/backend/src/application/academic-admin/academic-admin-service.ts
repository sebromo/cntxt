import { ApplicationError } from "../errors";
import type {
  AcademicAdminAccessPort,
  AcademicAdminRepository,
  AcademicAuditPage,
  AcademicIdentityOptions,
  AcademicRecordList
} from "../ports/academic-admin-repository";
import {
  AcademicAdminValidationError,
  academicAdminPage,
  academicIdentityCoordinates,
  academicKeyForAudit,
  normalizeAcademicPage,
  validateAcademicOverrideFields,
  validateAcademicOverrideRemoval,
  validateAcademicOverrideValue,
  validateAcademicRecordCreation,
  type AcademicEntity,
  type AcademicEntityKey,
  type AcademicFields
} from "../../domain/academic-admin/policy";

export class AcademicAdminService {
  constructor(
    private readonly repository: AcademicAdminRepository,
    private readonly access: AcademicAdminAccessPort
  ) {}

  async listRecords(
    actorId: string,
    entity: AcademicEntity,
    search: string,
    period: string,
    limit: number,
    offset: number
  ): Promise<AcademicRecordList> {
    await this.requireAcademicManage(actorId);
    const page = normalizeAcademicPage(limit, offset);
    return this.repository.listRecords(entity, search, period, page.limit, page.offset);
  }

  async writeRecord(
    actorId: string,
    entity: AcademicEntity,
    key: AcademicEntityKey,
    fields: AcademicFields,
    create: boolean
  ): Promise<void> {
    await this.requireAcademicManage(actorId);
    return this.translateValidation(async () => {
      if (create) {
        const record = validateAcademicRecordCreation(entity, key, fields);
        await this.repository.transaction(async (transaction) => {
          await transaction.createRecord(record.entity, record.key, record.fields);
          await transaction.recordAudit({
            actorId,
            action: "record_created",
            entity,
            key: record.key,
            newValue: fields
          });
        });
        return;
      }

      const auditKey = academicKeyForAudit(entity, key);
      const entries = validateAcademicOverrideFields(entity, fields);
      for (const [field, value] of entries) validateAcademicOverrideValue(entity, field, value);
      await this.repository.transaction(async (transaction) => {
        for (const [field, value] of entries) {
          if (entity === "group" && field === "teacher_id" && value && !(await transaction.teacherExists(value))) {
            throw new AcademicAdminValidationError("TEACHER_NOT_FOUND", "El docente seleccionado no existe.");
          }
          const oldValue = await transaction.sourceValue(entity, auditKey, field);
          const previousValue = (await transaction.overrideValue(entity, auditKey, field)) ?? oldValue;
          if (previousValue === value) continue;
          await transaction.setOverride(actorId, entity, auditKey, field, value);
          await transaction.recordAudit({
            actorId,
            action: "override_set",
            entity,
            key: auditKey,
            field,
            oldValue: previousValue,
            newValue: value
          });
        }
      });
    });
  }

  async removeOverride(actorId: string, entity: AcademicEntity, key: AcademicEntityKey, field: string): Promise<void> {
    await this.requireAcademicManage(actorId);
    return this.translateValidation(async () => {
      validateAcademicOverrideRemoval(entity, field);
      const auditKey = academicKeyForAudit(entity, key);
      await this.repository.transaction(async (transaction) => {
        const oldValue = await transaction.removeOverride(entity, auditKey, field);
        if (oldValue === null) {
          throw new ApplicationError("OVERRIDE_NOT_FOUND", "No existe una corrección local para ese campo.");
        }
        await transaction.recordAudit({
          actorId,
          action: "override_removed",
          entity,
          key: auditKey,
          field,
          oldValue
        });
      });
    });
  }

  async auditHistory(actorId: string, limit: number, offset: number): Promise<AcademicAuditPage> {
    await this.requireAdministrator(actorId);
    const page = academicAdminPage(limit, offset);
    return this.repository.auditHistory(page.limit, page.offset);
  }

  async identityOptions(actorId: string): Promise<AcademicIdentityOptions> {
    await this.requireAdministrator(actorId);
    return this.repository.identityOptions();
  }

  async linkTeacherIdentity(actorId: string, teacherId: string, authUserId: string): Promise<void> {
    await this.requireAdministrator(actorId);
    await this.repository.transaction(async (transaction) => {
      if (!(await transaction.activeTeacherExists(teacherId))) {
        throw new ApplicationError("TEACHER_NOT_FOUND", "El docente activo no existe.");
      }
      const identity = await transaction.identityProvider(authUserId);
      if (!identity) {
        throw new ApplicationError(
          "VERIFIED_IDENTITY_REQUIRED",
          "La cuenta debe tener una identidad institucional verificada."
        );
      }
      if (!(await transaction.isVerifiedUser(authUserId))) {
        throw new ApplicationError("VERIFIED_IDENTITY_REQUIRED", "La cuenta no existe o su correo no está verificado.");
      }

      const existing = await transaction.lockTeacherIdentityClaims(teacherId, authUserId);
      if (existing.length) {
        if (existing.some((link) => link.teacherId === teacherId && link.authUserId === authUserId)) return;
        throw new ApplicationError(
          "TEACHER_IDENTITY_CONFLICT",
          "El docente o la cuenta ya tiene otra asociación verificada."
        );
      }
      const coordinates = academicIdentityCoordinates(identity.providerId, identity.providerSubject, authUserId);
      await transaction.createTeacherIdentityLink(
        teacherId,
        authUserId,
        coordinates.providerIssuer,
        coordinates.providerSubject,
        actorId
      );
      await transaction.recordAudit({
        actorId,
        action: "teacher_identity_linked",
        entity: "teacher",
        key: { teacherId },
        newValue: { authUserId, ...coordinates }
      });
    });
  }

  async unlinkTeacherIdentity(actorId: string, teacherId: string): Promise<void> {
    await this.requireAdministrator(actorId);
    await this.repository.transaction(async (transaction) => {
      const link = await transaction.deleteTeacherIdentityLink(teacherId);
      if (!link) {
        throw new ApplicationError("TEACHER_IDENTITY_LINK_NOT_FOUND", "El docente no tiene una identidad vinculada.");
      }
      await transaction.recordAudit({
        actorId,
        action: "teacher_identity_unlinked",
        entity: "teacher",
        key: { teacherId },
        oldValue: link
      });
    });
  }

  private async requireAcademicManage(actorId: string): Promise<void> {
    if (!(await this.access.hasAcademicManagePermission(actorId))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  }

  private async requireAdministrator(actorId: string): Promise<void> {
    if (!(await this.access.isAdministrator(actorId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    }
  }

  private async translateValidation<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AcademicAdminValidationError) {
        throw new ApplicationError(error.code, error.message, undefined, "validation");
      }
      throw error;
    }
  }
}
