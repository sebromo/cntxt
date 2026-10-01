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
  nombre: string;
  apellido: string;
  email: string;
}

export interface Grupo {
  idGrupo: string;
  codigoCurso: string;
  nombreCurso: string;
  numeroGrupo: string;
  idDocente: string;
  nombreDocente: string;
  apellidoDocente: string;
  emailDocente: string;
}

export interface CursoIntegracion {
  idGrupo: string;
  codigoCursoFuncional: string;
  asignatura: string;
  numeroGrupo: string;
  nombresDeDocente: string;
  apellidosDeDocente: string;
}

export interface Estudiante {
  identificacion?: string;
  nombres?: string;
  apellidos?: string;
  email?: string;
  emailInstitucional?: string;
  CodigoEstudiante?: string;
  TipoDeIdentificacion?: string;
  Identificacion: string;
  ApellidosDeEstudiante?: string;
  NombresDeEstudiante?: string;
  Email?: string;
  EmailInstitucional?: string;
  TelefonoEstudiante?: string;
  CelularEstudiante?: string;
  DireccionEstudiante?: string;
  EstadoDeEstudiante?: string;
  Programa?: string;
  Convenio?: string;
  Departamento?: string;
  EstadoDeAsignatura?: string;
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
  id?: string | number;
  indicador?: string;
  nombre?: string;
  descripcion?: string;
  [key: string]: unknown;
}

export interface Curriculo {
  codigoCurso: string;
  nombre: string;
  unidadResultadoAprendizaje: string;
  unidadesDidacticas: unknown[];
  iras: Ira[];
}

export interface Integracion {
  idGrupo: string;
  asignatura: string;
  nombresDeDocente: string;
  apellidosDeDocente: string;
}

export interface ProyectoEquipo {
  numeroProyecto: number;
  titulo: string;
  contexto: string[];
  esPia: boolean;
  integraciones: Integracion[];
  estudiantes: Array<{ cedula: string; equipoNumero: number }>;
}

export interface ProyectoAula {
  idProyectoAula: string;
  periodo: number;
  idGrupo: string;
  codigoCurso: string;
  numeroGrupo: string;
  idDocente: string;
  nombreDocente: string;
  apellidoDocente: string;
  emailDocente: string;
  programa: string;
  titulo: string;
  enunciado: string;
  estado: string;
  fechaCreacion: string;
  fechaActualizacion: string;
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

export interface ContextoResponse {
  docente: Docente;
  grupos: Grupo[];
}

export interface ProyectoResponse {
  existe: boolean;
  proyecto: ProyectoAula | null;
}

export interface AuthUser {
  email: string;
  name?: string;
  picture?: string;
  subject: string;
}
