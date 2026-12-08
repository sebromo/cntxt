import type { AcademicEntity, AcademicEntityKey, AcademicFields } from "../../domain/academic-admin/policy";

export interface AcademicRecordList {
  total: number;
  records: Array<Record<string, unknown>>;
}

export interface AcademicAuditPage {
  total: number;
  rows: Array<Record<string, unknown>>;
}

export interface AcademicAuditEntry {
  actorId: string;
  action: string;
  entity: AcademicEntity;
  key: AcademicEntityKey;
  field?: string;
  oldValue?: unknown;
  newValue?: unknown;
}

export interface AcademicAdminTransaction {
  createRecord(entity: AcademicEntity, key: AcademicEntityKey, fields: AcademicFields): Promise<void>;
  teacherExists(teacherId: string): Promise<boolean>;
  sourceValue(entity: AcademicEntity, key: AcademicEntityKey, field: string): Promise<string>;
  overrideValue(entity: AcademicEntity, key: AcademicEntityKey, field: string): Promise<string | null>;
  setOverride(
    actorId: string,
    entity: AcademicEntity,
    key: AcademicEntityKey,
    field: string,
    value: string
  ): Promise<void>;
  removeOverride(entity: AcademicEntity, key: AcademicEntityKey, field: string): Promise<string | null>;
  recordAudit(entry: AcademicAuditEntry): Promise<void>;
}

export interface AcademicAdminRepository {
  listRecords(
    entity: AcademicEntity,
    search: string,
    period: string,
    limit: number,
    offset: number
  ): Promise<AcademicRecordList>;
  auditHistory(limit: number, offset: number): Promise<AcademicAuditPage>;
  transaction<T>(operation: (transaction: AcademicAdminTransaction) => Promise<T>): Promise<T>;
}

export interface AcademicAdminAccessPort {
  hasAcademicManagePermission(actorId: string): Promise<boolean>;
  isAdministrator(actorId: string): Promise<boolean>;
  reconcileAcademicIdentities?(actorId: string): Promise<void>;
}
