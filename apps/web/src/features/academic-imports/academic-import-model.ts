import type { AdminImport } from "../../api";

export type RowKind = "errors" | "warnings" | "discrepancies";

export const importStatusLabels: Record<AdminImport["status"], string> = {
  parsing: "Procesando",
  ready: "Lista para aplicar",
  invalid: "Con errores",
  applied: "Aplicada",
  failed: "Fallida",
  legacy: "Histórica"
};

export const summaryLabels: Record<string, string> = {
  period: "Período",
  periods: "Períodos",
  sourceRows: "Filas del archivo",
  acceptedRows: "Filas aceptadas",
  rejectedRows: "Filas rechazadas",
  duplicateRows: "Filas duplicadas consolidadas",
  warningCount: "Advertencias",
  validRows: "Filas válidas",
  errorRows: "Filas con errores",
  studentsSeen: "Estudiantes procesados",
  studentsCreated: "Estudiantes creados",
  studentsUpdated: "Estudiantes modificados",
  studentsUnchanged: "Estudiantes sin cambios",
  studentsRejected: "Estudiantes rechazados",
  teachersSeen: "Docentes procesados",
  teachersCreated: "Docentes creados",
  teachersUpdated: "Docentes modificados",
  teachersUnchanged: "Docentes sin cambios",
  teachersRejected: "Docentes rechazados",
  coursesSeen: "Asignaturas procesadas",
  coursesCreated: "Asignaturas creadas",
  coursesUpdated: "Asignaturas modificadas",
  coursesUnchanged: "Asignaturas sin cambios",
  coursesRejected: "Asignaturas rechazadas",
  groupsSeen: "Grupos procesados",
  groupsCreated: "Grupos creados",
  groupsUpdated: "Grupos modificados",
  groupsUnchanged: "Grupos sin cambios",
  groupsRejected: "Grupos rechazados",
  enrollmentsSeen: "Matrículas procesadas",
  newEnrollments: "Matrículas nuevas",
  changedEnrollments: "Matrículas modificadas",
  unchangedEnrollments: "Matrículas sin cambios",
  enrollmentsRejected: "Matrículas rechazadas",
  cancelledEnrollments: "Cancelaciones explícitas",
  newGroups: "Grupos nuevos",
  changedGroups: "Grupos modificados",
  teacherAssignmentConflicts: "Conflictos de docente",
  overrideDiscrepancies: "Correcciones locales distintas del archivo",
  unreportedActiveEnrollments: "Matrículas activas no informadas"
};
