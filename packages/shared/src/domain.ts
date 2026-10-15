export type ApiStatus = "SUCCESS" | "ERROR";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface Docente {
  idDocente: string;
  nombreDocente: string;
  apellidoDocente: string;
  emailDocenteInstitucional: string;
}

export interface Grupo {
  idGrupo: string;
  codigoCurso: string;
  nombreCurso: string;
  numeroGrupo: string;
  idDocente: string;
  nombreDocente: string;
  apellidoDocente: string;
  emailDocenteInstitucional: string;
}

export interface CursoIntegracion {
  idGrupo: string;
  codigoCursoFuncional: string;
  nombreCurso: string;
  numeroGrupo: string;
  nombreDocente: string;
  apellidoDocente: string;
}

export interface Estudiante {
  identificacion: string;
  nombres: string;
  apellidos: string;
}

export interface CatalogItem {
  id: string;
  nombre: string;
  grupoInv?: string;
}

export interface Catalogos {
  EvidenciasProducto: CatalogItem[];
  EvidenciasDesempeno: CatalogItem[];
  ModalidadesMuestra: CatalogItem[];
  LineasInvestigacion: CatalogItem[];
  AgendaCTEIEx: CatalogItem[];
  ContextoProyectos: CatalogItem[];
}

export interface Ira {
  id?: string;
  codigo?: string;
  uraId?: string;
  eraId?: string;
  uraNombre?: string;
  eraNombre?: string;
  indicador?: string;
  nombre?: string;
  descripcion?: string;
  [key: string]: unknown;
}

export interface Era {
  id: string;
  nombre: string;
  iras: Ira[];
}

export interface Ura {
  id: string;
  nombre: string;
  eras: Era[];
}

export interface Curriculo {
  codigoCurso: string;
  nombre: string;
  unidadResultadoAprendizaje: string;
  unidadesDidacticas: unknown[];
  uras: Ura[];
  iras: Ira[];
}

export const curriculumIraKey = (uraId: string, eraId: string, iraId: string): string =>
  JSON.stringify([uraId, eraId, iraId]);

export interface Integracion {
  idGrupo: string;
  nombreCurso: string;
  nombreDocente: string;
  apellidoDocente: string;
}

export interface ProyectoEquipo {
  numeroProyecto: number;
  titulo: string;
  contexto: string[];
  esPia: boolean;
  integraciones: Integracion[];
  estudiantes: Array<{ identificacion: string; equipoNumero: number }>;
}

export interface ProyectoAula {
  idProyectoAula: string;
  periodo: string;
  idGrupo: string;
  codigoCurso: string;
  numeroGrupo: string;
  idDocente: string;
  nombreDocente: string;
  apellidoDocente: string;
  emailDocenteInstitucional: string;
  programa: string;
  titulo: string;
  enunciado: string;
  estado: string;
  fechaCreacion: string;
  fechaActualizacion: string;
  version: number;
  autorizacionDatos: boolean;
  listaIras: string[];
  listaEvidenciasProducto: string[];
  listaEvidenciasDesempeno: string[];
  ModalidadMuestra: string;
  detalleModalidadMuestra: string;
  listaLineasInvest: string[];
  listaAgendaCteiEx: string[];
  listaProyectos: ProyectoEquipo[];
}

export interface ProyectoPayload {
  idGrupo: string;
  expectedVersion?: number;
  autorizacionDatos: boolean;
  titulo: string;
  enunciado: string;
  listaIras: string[];
  listaEvidenciasProducto: string[];
  listaEvidenciasDesempeno: string[];
  ModalidadMuestra: string;
  detalleModalidadMuestra: string;
  listaLineasInvest: string[];
  listaAgendaCteiEx: string[];
  listaProyectos: ProyectoEquipo[];
}

export interface ProyectoBorrador {
  estado: "Borrador";
  version: number;
  fechaActualizacion: string;
  payload: ProyectoPayload;
}

export interface ProyectoBorradorResumen {
  idGrupo: string;
  titulo: string;
  fechaActualizacion: string;
}

export interface ContextoResponse {
  docente: Docente;
  grupos: Grupo[];
}

export interface ProyectoResponse {
  existe: boolean;
  proyecto: ProyectoAula | null;
  borrador: ProyectoBorrador | null;
}

export interface AuthUser {
  email: string;
  name?: string;
  picture?: string;
  subject: string;
}
