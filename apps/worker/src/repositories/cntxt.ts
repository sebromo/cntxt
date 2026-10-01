import type { Catalogos, CursoIntegracion, Curriculo, Estudiante, Grupo, ProyectoAula, ProyectoPayload } from "@cntxt/shared";
import { FirestoreClient, fromFirestore, toFirestore, type FirestoreFields } from "../firestore/client";
import type { Env } from "../env";
import { HttpError } from "../errors";

const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const asString = (value: unknown): string => String(value ?? "").trim();
const asArray = <T>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
const pathSegment = (value: string): string => encodeURIComponent(value);

const studentFromDocument = (value: unknown): Estudiante => {
  const student = asRecord(value);
  return {
    ...student as unknown as Estudiante,
    identificacion: asString(student.identificacion || student.Identificacion),
    nombres: asString(student.nombres || student.NombresDeEstudiante),
    apellidos: asString(student.apellidos || student.ApellidosDeEstudiante),
    email: asString(student.email || student.Email),
    emailInstitucional: asString(student.emailInstitucional || student.EmailInstitucional)
  };
};

const COLLECTIONS = {
  configuration: "configuracion_cf",
  curricula: "curriculos_cf",
  enrollments: "matriculas_cf",
  classroomProjects: "proyectos_aula_cf"
} as const;

export class CntxtRepository {
  private readonly firestore: FirestoreClient;
  constructor(private readonly env: Env) {
    this.firestore = new FirestoreClient(env);
  }

  private documentPath(collection: string, id: string): string {
    return `${collection}/${pathSegment(id)}`;
  }

  async catalogs(): Promise<Catalogos> {
    const document = await this.firestore.getDocument(this.documentPath(COLLECTIONS.configuration, "catalogos"));
    if (!document) throw new HttpError(503, "CATALOGS_UNAVAILABLE", "No existe el documento de catálogos.");
    const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
    return {
      EvidenciasProducto: asArray(data.evidenciasProducto),
      EvidenciasDesempeno: asArray(data.evidenciasDesempeno),
      ModalidadesMuestra: asArray(data.modalidadesMuestra),
      LineasInvestigacion: asArray(data.lineasInvestigacion),
      AgendaCTEIEx: asArray(data.agendaCteiEx),
      ContextoProyectos: asArray(data.contextoProyectos)
    } as Catalogos;
  }

  private groupFromDocument(document: { fields?: FirestoreFields }): Grupo {
    const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
    const course = asRecord(data.curso);
    const teacher = asRecord(data.docente);
    return {
      idGrupo: asString(data.idGrupo),
      codigoCurso: asString(data.codigoCursoFuncional),
      nombreCurso: asString(course.asignaturaSinonimo || course.asignatura),
      numeroGrupo: asString(data.numeroGrupo),
      idDocente: asString(teacher.identificacionDocente),
      nombreDocente: asString(teacher.nombresDeDocente),
      apellidoDocente: asString(teacher.apellidosDeDocente),
      emailDocente: asString(teacher.emailInstitucionalDocente || teacher.emailDocente).toLowerCase()
    };
  }

  private groupParent(): string {
    return `projects/${this.env.GCP_PROJECT_ID}/databases/${this.env.FIRESTORE_DATABASE}/documents/${COLLECTIONS.enrollments}/${pathSegment(this.env.PERIODO_MATRICULAS)}`;
  }

  async groupsForEmail(email: string): Promise<Grupo[]> {
    const normalizedEmail = email.trim().toLowerCase();
    const query = {
      from: [{ collectionId: "grupos" }],
      where: { fieldFilter: { field: { fieldPath: "docente.emailInstitucionalDocente" }, op: "EQUAL", value: { stringValue: normalizedEmail } } }
    };
    const documents = await this.firestore.runQuery(this.groupParent(), query);
    if (documents.length > 0) return documents.map((document) => this.groupFromDocument(document));

    // Keep staging usable when an existing Firestore index/query representation lags the imported data.
    const allGroups = await this.firestore.runQuery(this.groupParent(), { from: [{ collectionId: "grupos" }] });
    const matches = allGroups
      .map((document) => this.groupFromDocument(document))
      .filter((group) => group.emailDocente === normalizedEmail);
    return matches;
  }

  async groupForUser(idGrupo: string, email: string): Promise<Grupo> {
    const document = await this.firestore.getDocument(`${COLLECTIONS.enrollments}/${pathSegment(this.env.PERIODO_MATRICULAS)}/grupos/${pathSegment(idGrupo)}`);
    if (!document) throw new HttpError(404, "GROUP_NOT_FOUND", "El grupo no existe.");
    const group = this.groupFromDocument(document);
    if (group.emailDocente !== email.toLowerCase()) throw new HttpError(403, "GROUP_FORBIDDEN", "El grupo no está asignado al usuario.");
    return group;
  }

  async studentsForGroup(idGrupo: string, email: string): Promise<Estudiante[]> {
    const document = await this.firestore.getDocument(`${COLLECTIONS.enrollments}/${pathSegment(this.env.PERIODO_MATRICULAS)}/grupos/${pathSegment(idGrupo)}`);
    if (!document) throw new HttpError(404, "GROUP_NOT_FOUND", "El grupo no existe.");
    const group = this.groupFromDocument(document);
    if (group.emailDocente !== email.toLowerCase()) throw new HttpError(403, "GROUP_FORBIDDEN", "El grupo no está asignado al usuario.");
    const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
    return asArray<unknown>(data.estudiantes).map(studentFromDocument);
  }

  async curriculum(code: string): Promise<Curriculo | null> {
    const document = await this.firestore.getDocument(this.documentPath(COLLECTIONS.curricula, code));
    if (!document) return null;
    const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
    return {
      codigoCurso: asString(data.codigo_curso || code),
      nombre: asString(data.nombre),
      unidadResultadoAprendizaje: asString(data.unidad_resultado_aprendizaje),
      unidadesDidacticas: asArray(data.unidades_didacticas),
      iras: asArray(data.iras)
    } as Curriculo;
  }

  async searchCourses(criterion: string): Promise<CursoIntegracion[]> {
    const normalized = criterion.trim().toUpperCase();
    const search = async (fieldPath: string): Promise<Array<{ name: string; fields?: FirestoreFields }>> => this.firestore.runQuery(this.groupParent(), {
      from: [{ collectionId: "grupos" }],
      where: { compositeFilter: { op: "AND", filters: [
        { fieldFilter: { field: { fieldPath }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: normalized } } },
        { fieldFilter: { field: { fieldPath }, op: "LESS_THAN", value: { stringValue: `${normalized}\uf8ff` } } }
      ] } },
      orderBy: [{ field: { fieldPath }, direction: "ASCENDING" }],
      limit: 50
    });
    const documents = (await Promise.all([search("codigoCursoFuncional"), search("curso.asignatura")])).flat();
    const seen = new Set<string>();
    const results: CursoIntegracion[] = [];
    for (const document of documents) {
      const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
      const course = asRecord(data.curso);
      const teacher = asRecord(data.docente);
      const result: CursoIntegracion = {
        idGrupo: asString(data.idGrupo), codigoCursoFuncional: asString(data.codigoCursoFuncional || course.codigoInterno),
        asignatura: asString(course.asignatura), numeroGrupo: asString(data.numeroGrupo),
        nombresDeDocente: asString(teacher.nombresDeDocente), apellidosDeDocente: asString(teacher.apellidosDeDocente)
      };
      if (result.idGrupo && !seen.has(result.idGrupo)) { seen.add(result.idGrupo); results.push(result); }
    }
    return results;
  }

  private projectId(group: Grupo): string {
    return `${this.env.PERIODO_OPERATIVO}-${group.idDocente}-${group.codigoCurso}-${group.numeroGrupo}`;
  }

  async projectForGroup(idGrupo: string, email: string): Promise<ProyectoAula | null> {
    const group = await this.groupForUser(idGrupo, email);
    const document = await this.firestore.getDocument(this.documentPath(COLLECTIONS.classroomProjects, this.projectId(group)));
    if (!document) return null;
    return this.projectFromDocument(document);
  }

  private projectFromDocument(document: { fields?: FirestoreFields }): ProyectoAula {
    const data = asRecord(Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)])));
    return {
      idProyectoAula: asString(data.id_proyecto_aula), periodo: Number(data.periodo ?? 0), idGrupo: asString(data.id_grupo),
      codigoCurso: asString(data.codigo_curso), numeroGrupo: asString(data.numero_grupo), idDocente: asString(data.id_docente),
      nombreDocente: asString(data.nombre_docente), apellidoDocente: asString(data.apellido_docente), emailDocente: asString(data.email_docente),
      programa: asString(data.programa), titulo: asString(data.titulo), enunciado: asString(data.enunciado), estado: asString(data.estado),
      fechaCreacion: asString(data.fecha_creacion), fechaActualizacion: asString(data.fecha_actualizacion), autorizacionDatos: data.autorizacion_datos === true,
      listaIras: asArray(data.iras), listaEvidenciasProducto: asArray(data.listaEvidenciasProducto), listaEvidenciasDesempeno: asArray(data.listaEvidenciasDesempeno),
      ModalidadMuestra: asString(data.ModalidadMuestra), detalleModalidadMuestra: asString(data.detalle_modalidad_muestra),
      listaLineasInvest: asArray(data.listaLineasInvest), listaAgendaCteiEx: asArray(data.listaAgendaCteiEx),
      listaProyectos: asArray<Record<string, unknown>>(data.proyectos).map((rawProject) => ({
        numeroProyecto: Number(rawProject.numero_proyecto ?? 0), titulo: asString(rawProject.titulo),
        contexto: asArray(rawProject.contexto).map(asString),
        esPia: rawProject.es_pia === true || asString(rawProject.tipo_proyecto).toUpperCase() === "PIA",
        integraciones: asArray<Record<string, unknown>>(rawProject.integraciones).map((integration) => ({
          idGrupo: asString(integration.idGrupo), asignatura: asString(integration.asignatura),
          nombresDeDocente: asString(integration.nombresDeDocente), apellidosDeDocente: asString(integration.apellidosDeDocente)
        })).filter((integration) => integration.idGrupo),
        estudiantes: asArray<Record<string, unknown>>(rawProject.estudiantes).map((student) => ({
          cedula: asString(student.cedula), equipoNumero: Number(student.equipo_numero ?? 0)
        }))
      }))
    } as ProyectoAula;
  }

  async saveProject(payload: ProyectoPayload, email: string): Promise<{ id: string; updated: boolean }> {
    const group = await this.groupForUser(payload.idGrupo, email);
    const existing = await this.firestore.getDocument(this.documentPath(COLLECTIONS.classroomProjects, this.projectId(group)));
    const now = new Date();
    const existingData = existing ? asRecord(Object.fromEntries(Object.entries(existing.fields ?? {}).map(([key, value]) => [key, fromFirestore(value)]))) : {};
    const id = this.projectId(group);
    const project = {
      id_proyecto_aula: id, periodo: Number(this.env.PERIODO_OPERATIVO), id_grupo: payload.idGrupo, autorizacion_datos: true,
      fecha_autorizacion_datos: now, codigo_curso: group.codigoCurso, numero_grupo: group.numeroGrupo, id_docente: group.idDocente,
      nombre_docente: group.nombreDocente, apellido_docente: group.apellidoDocente, email_docente: email, programa: null,
      titulo: payload.titulo.trim(), enunciado: payload.enunciado.trim(), estado: "Enviado",
      fecha_creacion: existingData.fecha_creacion ? new Date(String(existingData.fecha_creacion)) : now, fecha_actualizacion: now,
      iras: payload.listaIras.map(String), listaEvidenciasProducto: payload.listaEvidenciasProducto.map(String),
      listaEvidenciasDesempeno: payload.listaEvidenciasDesempeno.map(String), ModalidadMuestra: payload.ModalidadMuestra,
      detalle_modalidad_muestra: payload.detalleModalidadMuestra.trim(), listaLineasInvest: payload.listaLineasInvest.map(String),
      listaAgendaCteiEx: payload.listaAgendaCteiEx.map(String), proyectos: payload.listaProyectos.map((item) => ({
        numero_proyecto: item.numeroProyecto, titulo: item.titulo.trim(), contexto: item.contexto, tipo_proyecto: item.esPia ? "PIA" : "PA",
        es_pia: item.esPia, integraciones: item.esPia ? item.integraciones : [], estudiantes: item.estudiantes.map((student) => ({ cedula: student.cedula, equipo_numero: student.equipoNumero }))
      }))
    };
    const serialized = toFirestore(project);
    if (!("mapValue" in serialized)) throw new HttpError(500, "SERIALIZATION_ERROR", "No fue posible serializar el proyecto.");
    await this.firestore.patchDocument(this.documentPath(COLLECTIONS.classroomProjects, id), serialized.mapValue.fields);
    return { id, updated: Boolean(existing) };
  }
}
