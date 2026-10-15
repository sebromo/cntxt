import type { Catalogos, ProyectoPayload } from "./domain";

export class ValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "ValidationError";
    this.details = details;
  }
}

const text = (value: unknown): string => String(value ?? "").trim();

const requireCatalogIds = (
  values: string[],
  allowed: { id: string }[],
  label: string,
  errors: string[]
): void => {
  if (values.length === 0) {
    errors.push(`Debe seleccionarse al menos una ${label}.`);
    return;
  }
  const ids = new Set(allowed.map((item) => text(item.id)));
  const seen = new Set<string>();
  values.forEach((value) => {
    const id = text(value);
    if (!ids.has(id)) {
      errors.push(`ID inválido para ${label}: ${value}.`);
    }
    if (seen.has(id)) errors.push(`ID repetido para ${label}: ${value}.`);
    seen.add(id);
  });
};

export const validateProjectPayload = (
  payload: ProyectoPayload,
  catalogs: Catalogos,
  enrolledIds: Set<string>
): void => {
  const errors: string[] = [];
  if (!text(payload.idGrupo)) errors.push("Debe seleccionarse un grupo.");
  if (payload.autorizacionDatos !== true) {
    errors.push("Debe autorizar el tratamiento de datos personales.");
  }
  if (!text(payload.titulo)) errors.push("El proyecto debe tener un título.");
  if (!text(payload.enunciado)) errors.push("El proyecto debe tener un enunciado.");
  if (!Array.isArray(payload.listaIras) || payload.listaIras.length === 0) {
    errors.push("Debe seleccionarse o registrar al menos un indicador IRA.");
  } else if (new Set(payload.listaIras.map(text)).size !== payload.listaIras.length) {
    errors.push("No se puede repetir un indicador IRA.");
  }
  requireCatalogIds(payload.listaEvidenciasProducto, catalogs.EvidenciasProducto, "evidencia de producto", errors);
  requireCatalogIds(payload.listaEvidenciasDesempeno, catalogs.EvidenciasDesempeno, "evidencia de desempeño", errors);
  requireCatalogIds(payload.listaLineasInvest, catalogs.LineasInvestigacion, "línea de investigación", errors);
  requireCatalogIds(payload.listaAgendaCteiEx, catalogs.AgendaCTEIEx, "agenda CTeI+Ex", errors);

  const modality = text(payload.ModalidadMuestra);
  if (!modality) errors.push("Debe seleccionarse una modalidad de muestra.");
  else if (!catalogs.ModalidadesMuestra.some((item) => text(item.id) === modality)) {
    errors.push(`ID inválido para la modalidad de muestra: ${modality}.`);
  }
  if (!text(payload.detalleModalidadMuestra)) {
    errors.push("Debe ingresar la información adicional de la modalidad.");
  }

  if (!Array.isArray(payload.listaProyectos) || payload.listaProyectos.length === 0) {
    errors.push("Debe existir al menos un proyecto específico de equipo.");
  }

  const projectNumbers = new Set<number>();
  const studentTeams = new Map<string, number>();
  for (const project of payload.listaProyectos ?? []) {
    if (!Number.isInteger(project.numeroProyecto) || project.numeroProyecto < 1 || project.numeroProyecto > 999) {
      errors.push("El número de proyecto/equipo debe ser un entero entre 1 y 999.");
    } else if (projectNumbers.has(project.numeroProyecto)) {
      errors.push(`El proyecto/equipo ${project.numeroProyecto} está repetido.`);
    } else {
      projectNumbers.add(project.numeroProyecto);
    }
    if (!text(project.titulo)) errors.push(`El equipo ${project.numeroProyecto} debe tener título.`);
    if (project.esPia && project.integraciones.length === 0) {
      errors.push("Los proyectos integradores deben indicar al menos una integración.");
    }
    if (!project.contexto.length) errors.push(`El equipo ${project.numeroProyecto} debe indicar un contexto.`);
    project.contexto.forEach((id) => {
      if (!catalogs.ContextoProyectos.some((item) => text(item.id) === text(id))) {
        errors.push(`ID inválido para contexto: ${id}.`);
      }
    });
    if (new Set(project.contexto.map(text)).size !== project.contexto.length) {
      errors.push(`El equipo ${project.numeroProyecto} tiene contextos repetidos.`);
    }
    if (new Set(project.integraciones.map((integration) => text(integration.idGrupo))).size !== project.integraciones.length) {
      errors.push(`El equipo ${project.numeroProyecto} tiene grupos de integración repetidos.`);
    }
    if (!project.estudiantes.length) errors.push(`El equipo ${project.numeroProyecto} debe tener estudiantes.`);
    for (const student of project.estudiantes) {
      const identificacion = text(student.identificacion);
      if (!identificacion) errors.push("Existe un estudiante sin identificación válida.");
      if (!enrolledIds.has(identificacion)) errors.push(`El estudiante ${identificacion} no está matriculado en el grupo.`);
      if (studentTeams.has(identificacion)) errors.push(`El estudiante ${identificacion} pertenece a más de un equipo.`);
      if (student.equipoNumero !== project.numeroProyecto) {
        errors.push(`El estudiante ${identificacion} no pertenece al equipo indicado.`);
      }
      studentTeams.set(identificacion, project.numeroProyecto);
    }
  }

  if (errors.length > 0) throw new ValidationError("El proyecto no cumple las validaciones.", errors);
};
