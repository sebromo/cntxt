import { useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { CatalogItem, Catalogos, ContextoResponse, Curriculo, Estudiante, Grupo, Ira, ProyectoEquipo, ProyectoPayload } from "@cntxt/shared";
import { api, ApiClientError } from "./api";
import { signInWithGoogle } from "./auth";
import { FORM_HELP } from "./formHelp";

const blankTeam = (number: number): ProyectoEquipo => ({ numeroProyecto: number, titulo: "", contexto: [], esPia: false, integraciones: [], estudiantes: [] });

export function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem("cntxt_id_token") ?? "");
  const [context, setContext] = useState<ContextoResponse | null>(null);
  const [catalogs, setCatalogs] = useState<Catalogos | null>(null);
  const [group, setGroup] = useState<Grupo | null>(null);
  const [students, setStudents] = useState<Estudiante[]>([]);
  const [curriculum, setCurriculum] = useState<Curriculo | null>(null);
  const [project, setProject] = useState<ProyectoPayload>(() => emptyPayload(""));
  const [existingProject, setExistingProject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    setBusy(true);
    Promise.all([api.context(token), api.catalogs(token)])
      .then(([loadedContext, loadedCatalogs]) => { setContext(loadedContext); setCatalogs(loadedCatalogs); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "No fue posible cargar el contexto."))
      .finally(() => setBusy(false));
  }, [token]);

  const chooseGroup = async (selected: Grupo) => {
    if (!token || !catalogs) return;
    setGroup(selected); setStudents([]); setCurriculum(null); setBusy(true); setError(""); setMessage("");
    try {
      const [studentsResult, curriculumResult, projectResult] = await Promise.allSettled([
        api.students(token, selected.idGrupo), api.curriculum(token, selected.codigoCurso), api.project(token, selected.idGrupo)
      ]);
      if (studentsResult.status === "fulfilled") setStudents(studentsResult.value.estudiantes);
      if (curriculumResult.status === "fulfilled") setCurriculum(curriculumResult.value);
      if (projectResult.status === "fulfilled") {
        setExistingProject(projectResult.value.existe);
        setProject(projectResult.value.proyecto ? toPayload(projectResult.value.proyecto) : emptyPayload(selected.idGrupo));
      } else {
        setExistingProject(false);
        setProject(emptyPayload(selected.idGrupo));
      }
      const failures = [studentsResult, curriculumResult, projectResult]
        .filter((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failures.length > 0) {
        const reason = failures[0]?.reason;
        setError(reason instanceof Error ? reason.message : "No fue posible cargar todos los datos del grupo.");
      }
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!token) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const saved = await api.saveProject(token, project);
      setExistingProject(true); setMessage(`Proyecto ${saved.idProyectoAula} ${saved.actualizado ? "actualizado" : "creado"}.`);
    } catch (reason) {
      if (reason instanceof ApiClientError && reason.status === 422) setError(reason.message);
      else setError(reason instanceof Error ? reason.message : "No fue posible guardar el proyecto.");
    } finally { setBusy(false); }
  };

  if (!token) return <Login onLogin={(value) => { sessionStorage.setItem("cntxt_id_token", value); setToken(value); }} error={error} />;
  if (!context || !catalogs) return <Shell><Loading text={busy ? "Cargando contexto institucional..." : "Sin contexto"} error={error} onLogout={() => logout(setToken)} /></Shell>;

  return <Shell>
    <header className="topbar"><div><span className="eyebrow">CNTXT / REGISTRO ACADÉMICO</span><h1>Proyectos de aula</h1></div><button className="button subtle" onClick={() => logout(setToken)}>Cerrar sesión</button></header>
    <section className="identity"><div><span className="label">Docente</span><strong>{context.docente.nombre} {context.docente.apellido}</strong></div><div><span className="label">Cuenta</span><strong>{context.docente.email}</strong></div><div><span className="label">Grupos</span><strong>{context.grupos.length}</strong></div></section>
    <main className="workspace">
      <aside className="group-list"><div className="section-heading"><span className="eyebrow">MIS GRUPOS</span><span className="count">{context.grupos.length}</span></div>{context.grupos.map((item) => <button key={item.idGrupo} className={`group-card ${group?.idGrupo === item.idGrupo ? "selected" : ""}`} onClick={() => void chooseGroup(item)}><span>{item.codigoCurso}</span><strong>{item.nombreCurso || "Curso sin nombre"}</strong><small>Grupo {item.numeroGrupo}</small></button>)}</aside>
      <section className="editor">{!group ? <EmptyState /> : <ProjectEditorWithFeatures project={project} setProject={setProject} group={group} students={students} catalogs={catalogs} curriculum={curriculum} existing={existingProject} busy={busy} message={message} error={error} token={token} onSave={() => void save()} />}</section>
    </main>
  </Shell>;
}

const emptyPayload = (idGrupo: string): ProyectoPayload => ({ idGrupo, autorizacionDatos: false, titulo: "", enunciado: "", listaIras: [], listaEvidenciasProducto: [], listaEvidenciasDesempeno: [], ModalidadMuestra: "", detalleModalidadMuestra: "", listaLineasInvest: [], listaAgendaCteiEx: [], listaProyectos: [blankTeam(1)] });
const toPayload = (project: { idGrupo: string; titulo: string; enunciado: string; autorizacionDatos: boolean; listaIras: string[]; listaEvidenciasProducto: string[]; listaEvidenciasDesempeno: string[]; ModalidadMuestra: string; detalleModalidadMuestra: string; listaLineasInvest: string[]; listaAgendaCteiEx: string[]; listaProyectos: ProyectoEquipo[] }): ProyectoPayload => ({ ...project });
const logout = (setToken: (value: string) => void) => { sessionStorage.removeItem("cntxt_id_token"); setToken(""); };

function Login({ onLogin, error }: { onLogin: (token: string) => void; error: string }) { const [busy, setBusy] = useState(false); const [localError, setLocalError] = useState(""); return <div className="login"><div className="login-panel"><span className="eyebrow">CNTXT / PASCUAL BRAVO</span><h1>Registra el contexto de tu curso.</h1><p>Una única vista para conectar currículo, matrícula y proyecto de aula.</p><button className="button primary" disabled={busy} onClick={() => { setBusy(true); setLocalError(""); void signInWithGoogle().then(onLogin).catch((reason: unknown) => setLocalError(reason instanceof Error ? reason.message : "No fue posible iniciar sesión.")).finally(() => setBusy(false)); }}>{busy ? "Abriendo Google..." : "Ingresar con cuenta institucional"}</button>{(error || localError) && <div className="alert error">{error || localError}</div>}<small>Solo cuentas institucionales verificadas.</small></div></div>; }
function Shell({ children }: { children: ReactNode }) {
  return <div className="app-shell"><div className="page-frame"><img className="institution-banner" src="https://lh3.googleusercontent.com/d/1hUwddEefG1UiQgir6NPqTWfjC77BH8-H" alt="Banner institucional de la Institución Universitaria Pascual Bravo" /><header className="page-title"><span className="eyebrow">PASCUAL BRAVO · FORMACIÓN ACADÉMICA</span><h1>Formulario de Registro de Proyectos de Aula</h1></header>{children}</div></div>;
}
function Loading({ text, error, onLogout }: { text: string; error: string; onLogout: () => void }) { return <div className="loading"><span className="eyebrow">CNTXT</span><h2>{text}</h2>{error && <div className="alert error">{error}</div>}<button className="button subtle" onClick={onLogout}>Volver al acceso</button></div>; }
function EmptyState() { return <div className="empty"><span className="eyebrow">SELECCIONA UN GRUPO</span><h2>Elige un grupo para abrir su proyecto de aula.</h2><p>La matrícula, el currículo y los catálogos se cargarán al seleccionar un grupo.</p></div>; }

function LegacyProjectEditor({ project, setProject, group, students, catalogs, curriculum, existing, busy, message, error, onSave }: { project: ProyectoPayload; setProject: Dispatch<SetStateAction<ProyectoPayload>>; group: Grupo; students: Estudiante[]; catalogs: Catalogos; curriculum: Curriculo | null; existing: boolean; busy: boolean; message: string; error: string; onSave: () => void }) {
  const studentOptions = useMemo(() => students.map((student) => ({ id: student.identificacion || student.Identificacion, label: `${student.nombres || student.NombresDeEstudiante || ""} ${student.apellidos || student.ApellidosDeEstudiante || ""}`.trim() || student.identificacion || student.Identificacion })), [students]);
  const update = <K extends keyof ProyectoPayload>(key: K, value: ProyectoPayload[K]) => setProject((current) => ({ ...current, [key]: value }));
  const updateTeam = (index: number, patch: Partial<ProyectoEquipo>) => setProject((current) => ({ ...current, listaProyectos: current.listaProyectos.map((team, teamIndex) => teamIndex === index ? { ...team, ...patch } : team) }));
  return <div className="form-panel"><div className="editor-heading"><div><span className="eyebrow">{group.codigoCurso} / GRUPO {group.numeroGrupo}</span><h2>{existing ? "Actualiza el proyecto" : "Construye el proyecto"}</h2><p>{group.nombreCurso || "Curso sin nombre"} · {students.length} estudiantes matriculados</p></div><span className="status">{busy ? "Sincronizando" : existing ? "Guardado" : "Borrador"}</span></div>{curriculum && <div className="context-strip"><span><b>Currículo</b>{curriculum.nombre || curriculum.codigoCurso}</span><span><b>IRA disponibles</b>{curriculum.iras.length}</span></div>}<Field label="Título general"><input value={project.titulo} onChange={(event) => update("titulo", event.target.value)} placeholder="Título del Proyecto de Aula" /></Field><Field label="Enunciado"><textarea value={project.enunciado} onChange={(event) => update("enunciado", event.target.value)} placeholder="Describe el reto académico y su contexto." rows={4} /></Field><div className="field-grid"><CatalogSelect label="Modalidad de muestra" value={project.ModalidadMuestra} options={catalogs.ModalidadesMuestra} onChange={(value) => update("ModalidadMuestra", value)} /><Field label="Detalle de modalidad"><input value={project.detalleModalidadMuestra} onChange={(event) => update("detalleModalidadMuestra", event.target.value)} /></Field></div><CatalogChecks label="Evidencias de producto" values={project.listaEvidenciasProducto} options={catalogs.EvidenciasProducto} onChange={(value) => update("listaEvidenciasProducto", value)} /><CatalogChecks label="Evidencias de desempeño" values={project.listaEvidenciasDesempeno} options={catalogs.EvidenciasDesempeno} onChange={(value) => update("listaEvidenciasDesempeno", value)} /><CatalogChecks label="Líneas de investigación" values={project.listaLineasInvest} options={catalogs.LineasInvestigacion} onChange={(value) => update("listaLineasInvest", value)} /><CatalogChecks label="Agenda CTeI+Ex" values={project.listaAgendaCteiEx} options={catalogs.AgendaCTEIEx} onChange={(value) => update("listaAgendaCteiEx", value)} /><section className="teams"><div className="section-heading"><div><span className="eyebrow">EQUIPOS</span><h3>Proyectos específicos</h3></div><button className="button subtle" onClick={() => update("listaProyectos", [...project.listaProyectos, blankTeam(project.listaProyectos.length + 1)])}>+ Añadir equipo</button></div>{project.listaProyectos.map((team, index) => <div className="team" key={team.numeroProyecto}><div className="team-title"><span>Equipo {team.numeroProyecto}</span><label><input type="checkbox" checked={team.esPia} onChange={(event) => updateTeam(index, { esPia: event.target.checked })} /> PIA</label></div><Field label="Título del equipo"><input value={team.titulo} onChange={(event) => updateTeam(index, { titulo: event.target.value })} /></Field><CatalogChecks label="Contexto" values={team.contexto} options={catalogs.ContextoProyectos} onChange={(value) => updateTeam(index, { contexto: value })} /><label className="field-label">Estudiantes<select multiple value={team.estudiantes.map((student) => student.cedula)} onChange={(event) => updateTeam(index, { estudiantes: Array.from(event.target.selectedOptions, (option) => ({ cedula: option.value, equipoNumero: team.numeroProyecto })) })}>{studentOptions.map((student) => <option key={student.id} value={student.id}>{student.label}</option>)}</select></label></div>)}</section><label className="consent"><input type="checkbox" checked={project.autorizacionDatos} onChange={(event) => update("autorizacionDatos", event.target.checked)} /> Autorizo el tratamiento de los datos personales necesarios para este registro.</label>{message && <div className="alert success">{message}</div>}{error && <div className="alert error">{error}</div>}<button className="button primary save" disabled={busy} onClick={onSave}>{busy ? "Guardando..." : existing ? "Actualizar proyecto" : "Guardar proyecto"}</button></div>;
}

void LegacyProjectEditor;

function ProjectEditorV2({ project, setProject, group, students, catalogs, curriculum, existing, busy, message, error, token, onSave }: { project: ProyectoPayload; setProject: Dispatch<SetStateAction<ProyectoPayload>>; group: Grupo; students: Estudiante[]; catalogs: Catalogos; curriculum: Curriculo | null; existing: boolean; busy: boolean; message: string; error: string; token: string; onSave: () => void }) {
  const update = <K extends keyof ProyectoPayload>(key: K, value: ProyectoPayload[K]) => setProject((current) => ({ ...current, [key]: value }));
  const updateTeam = (index: number, patch: Partial<ProyectoEquipo>) => setProject((current) => ({ ...current, listaProyectos: current.listaProyectos.map((team, teamIndex) => teamIndex === index ? { ...team, ...patch } : team) }));
  const options = students.map((student) => ({ id: student.identificacion || student.Identificacion || "", label: `${student.nombres || student.NombresDeEstudiante || ""} ${student.apellidos || student.ApellidosDeEstudiante || ""}`.trim() || student.identificacion || student.Identificacion || "" })).filter((student) => student.id);
  const [policyOpen, setPolicyOpen] = useState(false);
  return <div className="form-panel">
    <div className="editor-heading"><div><span className="eyebrow">{group.codigoCurso} / GRUPO {group.numeroGrupo}</span><h2>{existing ? "Actualiza el proyecto" : "Registro de proyecto de aula"}</h2><p>{group.nombreCurso || "Curso sin nombre"} · {students.length} estudiantes matriculados</p></div><span className="status">{busy ? "Sincronizando" : existing ? "Guardado" : "Borrador"}</span></div>
    <section className="legacy-card">
      <h3 className="legacy-card-header">Experiencia de aprendizaje planteada</h3>
      <div className="legacy-card-body">
        <div className="selected-course"><strong>Curso seleccionado:</strong><span>{group.idGrupo} - {group.nombreCurso || "Curso sin nombre"}</span></div>
        <Field label="Título de la experiencia de aprendizaje" helpId="nombreExperiencia"><input value={project.titulo} onChange={(event) => update("titulo", event.target.value)} placeholder="Ejemplo: Diseño de una máquina sostenible" /></Field>
        <Field label="Descripción de la experiencia de aprendizaje" helpId="descripcionExperiencia"><textarea value={project.enunciado} onChange={(event) => update("enunciado", event.target.value)} placeholder="Describa la experiencia, sus objetivos, actividades y resultados esperados." rows={5} /></Field>
        <div className="selector-row"><IraSelector curriculum={curriculum} values={project.listaIras} onChange={(value) => update("listaIras", value)} /><CatalogChecks label="Líneas de investigación" helpId="lineasInvestigacion" values={project.listaLineasInvest} options={catalogs.LineasInvestigacion} onChange={(value) => update("listaLineasInvest", value)} /></div>
        <div className="selector-row"><CatalogChecks label="Evidencias de producto" helpId="evidenciasProducto" values={project.listaEvidenciasProducto} options={catalogs.EvidenciasProducto} onChange={(value) => update("listaEvidenciasProducto", value)} /><CatalogChecks label="Evidencias de desempeño" helpId="evidenciasDesempeno" values={project.listaEvidenciasDesempeno} options={catalogs.EvidenciasDesempeno} onChange={(value) => update("listaEvidenciasDesempeno", value)} /></div>
        <div className="selector-row"><CatalogSelect label="Espacio de presentación o entrega" helpId="modalidadMuestra" placeholder="Seleccionar espacio de presentación o entrega" value={project.ModalidadMuestra} options={catalogs.ModalidadesMuestra} onChange={(value) => update("ModalidadMuestra", value)} /><CatalogChecks label="Agenda CTeI+Ex" helpId="agendaCteiEx" values={project.listaAgendaCteiEx} options={catalogs.AgendaCTEIEx} onChange={(value) => update("listaAgendaCteiEx", value)} /></div>
        {project.ModalidadMuestra && <Field label="Información adicional de la presentación o entrega" helpId="informacionModalidad"><textarea value={project.detalleModalidadMuestra} onChange={(event) => update("detalleModalidadMuestra", event.target.value)} rows={4} maxLength={2000} placeholder="Si tiene requerimientos específicos de montaje y logística que requiere para su curso indíquelos aquí, de lo contrario escriba N/A. Si su entrega es en aula abierta, cerrada o externa, indique fecha, hora y lugar." /></Field>}
      </div>
    </section>
    <section className="legacy-card">
      <h3 className="legacy-card-header">Asignación de equipos de estudiantes</h3>
      <div className="legacy-card-body"><p className="helper-copy">Registre los integrantes de cada equipo de estudiantes según como usted haya establecido la división de su curso. Deberá registrar un equipo por cada grupo de estudiantes, independientemente de que todos hagan el mismo proyecto o no.</p>
        {project.listaProyectos.map((team, index) => <div className="team" key={team.numeroProyecto}><div className="team-title"><span>Integrantes del equipo {team.numeroProyecto} <HelpButton helpId="integrantesEquipo" text="Seleccione los estudiantes que realmente conforman este equipo de trabajo." /></span><button type="button" className="button danger" onClick={() => update("listaProyectos", project.listaProyectos.filter((_, teamIndex) => teamIndex !== index))}>Eliminar proyecto</button></div><StudentSelector options={options} teams={project.listaProyectos} teamIndex={index} onChange={(value) => updateTeam(index, { estudiantes: value })} /><Field label="Título del proyecto del equipo" helpId="tituloProyectoEquipo"><input value={team.titulo} onChange={(event) => updateTeam(index, { titulo: event.target.value })} placeholder="Ej: Diseño de una máquina trituradora" /></Field><CatalogChecks label="Ámbito de contextualización / articulación" helpId="contextoProyecto" values={team.contexto} options={catalogs.ContextoProyectos} onChange={(value) => updateTeam(index, { contexto: value })} /><Field label="¿Es un Proyecto de Aula (PA) o un Proyecto Integrador de Aula (PIA)?" helpId="tipoProyecto"><select value={team.esPia ? "PIA" : "PA"} onChange={(event) => updateTeam(index, { esPia: event.target.value === "PIA", integraciones: event.target.value === "PIA" ? team.integraciones : [] })}><option value="">Seleccionar tipo de proyecto</option><option value="PA">PA</option><option value="PIA">PIA</option></select></Field>{team.esPia && <PiaSelector token={token} selected={team.integraciones} onChange={(value) => updateTeam(index, { integraciones: value })} />}</div>)}
        <button type="button" className="button success-button" onClick={() => update("listaProyectos", [...project.listaProyectos, blankTeam(project.listaProyectos.length + 1)])}>+ Agregar equipo de estudiantes</button>
      </div>
    </section>
    <div className="consent-area"><label className="consent"><input type="checkbox" checked={project.autorizacionDatos} onChange={(event) => update("autorizacionDatos", event.target.checked)} /> He leído y autorizo el tratamiento de los datos personales necesarios para registrar, organizar y divulgar la información de este Proyecto de Aula, de acuerdo con la <button type="button" className="policy-link" onClick={() => setPolicyOpen(true)}>política de tratamiento de datos</button>.</label>{message && <div className="alert success">{message}</div>}{error && <div className="alert error">{error}</div>}<button className="button primary save" disabled={busy} onClick={onSave}>{busy ? "Guardando..." : existing ? "Actualizar proyecto" : "Guardar Registro"}</button></div>
    {policyOpen && <div className="help-backdrop" role="presentation" onClick={() => setPolicyOpen(false)}><div className="help-modal policy-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><div className="help-modal-header"><strong>Tratamiento de datos personales</strong><button type="button" onClick={() => setPolicyOpen(false)} aria-label="Cerrar">×</button></div><p>La Institución Universitaria Pascual Bravo tratará los datos personales suministrados en este formulario para registrar, organizar, gestionar y divulgar la información de los Proyectos de Aula, así como para elaborar las constancias relacionadas con estas actividades.</p><p>El tratamiento se realizará conforme a la normativa colombiana sobre protección de datos personales y a la política institucional vigente. El titular podrá ejercer sus derechos de conocer, actualizar, rectificar, solicitar la supresión de sus datos o retirar la autorización, cuando sea procedente, a través de los canales institucionales definidos.</p><p className="legacy-muted">La información detallada, los canales de atención y los demás derechos aplicables se encuentran en la política institucional de tratamiento de datos personales.</p></div></div>}
  </div>;
}

function StudentSelector({ options, teams, teamIndex, onChange }: { options: Array<{ id: string; label: string }>; teams: ProyectoEquipo[]; teamIndex: number; onChange: (value: ProyectoEquipo["estudiantes"]) => void }) {
  const selected = new Set(teams[teamIndex]?.estudiantes.map((student) => student.cedula) ?? []);
  const assignedElsewhere = new Set(teams.flatMap((team, index) => index === teamIndex ? [] : team.estudiantes.map((student) => student.cedula)));
  return <MultiSelectDropdown label="Integrantes del equipo" options={options} values={[...selected]} disabledValues={[...assignedElsewhere]} onChange={(value) => { const next = new Set(value); onChange([...next].map((cedula) => ({ cedula, equipoNumero: teams[teamIndex]?.numeroProyecto ?? teamIndex + 1 }))); }} emptyText="No hay estudiantes disponibles." />;
}

function ProjectEditorWithFeatures({ project, setProject, group, students, catalogs, curriculum, existing, busy, message, error, token, onSave }: { project: ProyectoPayload; setProject: Dispatch<SetStateAction<ProyectoPayload>>; group: Grupo; students: Estudiante[]; catalogs: Catalogos; curriculum: Curriculo | null; existing: boolean; busy: boolean; message: string; error: string; token: string; onSave: () => void }) {
  return <ProjectEditorV2 project={project} setProject={setProject} group={group} students={students} catalogs={catalogs} curriculum={curriculum} existing={existing} busy={busy} message={message} error={error} token={token} onSave={onSave} />;
}

void LegacyParityEditor;

function LegacyParityEditor({ project, setProject, group, students, catalogs, curriculum, existing, busy, message, error, token, onSave }: { project: ProyectoPayload; setProject: Dispatch<SetStateAction<ProyectoPayload>>; group: Grupo; students: Estudiante[]; catalogs: Catalogos; curriculum: Curriculo | null; existing: boolean; busy: boolean; message: string; error: string; token: string; onSave: () => void }) {
  const update = <K extends keyof ProyectoPayload>(key: K, value: ProyectoPayload[K]) => setProject((current) => ({ ...current, [key]: value }));
  const updateTeam = (index: number, patch: Partial<ProyectoEquipo>) => setProject((current) => ({ ...current, listaProyectos: current.listaProyectos.map((team, teamIndex) => teamIndex === index ? { ...team, ...patch } : team) }));
  const addTeam = () => update("listaProyectos", [...project.listaProyectos, blankTeam(project.listaProyectos.length + 1)]);
  const removeTeam = (index: number) => update("listaProyectos", project.listaProyectos.filter((_, teamIndex) => teamIndex !== index).map((team, teamIndex) => ({ ...team, numeroProyecto: teamIndex + 1 })));
  const [policyOpen, setPolicyOpen] = useState(false);
  const detailVisible = Boolean(project.ModalidadMuestra);

  return <div className="legacy-editor">
    <div className="editor-heading legacy-context"><div><span className="eyebrow">{group.codigoCurso} / GRUPO {group.numeroGrupo}</span><h2>{existing ? "Actualiza el proyecto" : "Registro de proyecto de aula"}</h2><p>{group.nombreCurso || "Curso sin nombre"} · {students.length} estudiantes matriculados</p></div><span className="status">{busy ? "Sincronizando" : existing ? "Guardado" : "Borrador"}</span></div>

    <section className="legacy-card">
      <div className="legacy-card-header">Experiencia de aprendizaje planteada</div>
      <div className="legacy-card-body">
        <div className="selected-course-badge"><div className="curso-contexto"><strong>Curso seleccionado:</strong><span>{group.idGrupo} · {group.nombreCurso || "Curso sin nombre"}</span></div></div>
        <Field label="Título de la experiencia de aprendizaje" helpId="nombreExperiencia"><input value={project.titulo} onChange={(event) => update("titulo", event.target.value)} placeholder="Ejemplo: Diseño de una máquina sostenible" /></Field>
        <Field label="Descripción de la experiencia de aprendizaje" helpId="descripcionExperiencia"><textarea value={project.enunciado} onChange={(event) => update("enunciado", event.target.value)} placeholder="Describa la experiencia, sus objetivos, actividades y resultados esperados." rows={5} /></Field>
        <div className="legacy-selector-row">
          <div>{curriculum ? <IraSelector curriculum={curriculum} values={project.listaIras} onChange={(value) => update("listaIras", value)} /> : <CatalogChecks label="Indicadores de Resultado de Aprendizaje (IRA)" helpId="resultadosAprendizaje" values={project.listaIras} options={[]} onChange={(value) => update("listaIras", value)} />}</div>
          <CatalogChecks label="Líneas de investigación" helpId="lineasInvestigacion" values={project.listaLineasInvest} options={catalogs.LineasInvestigacion} onChange={(value) => update("listaLineasInvest", value)} />
        </div>
        <div className="legacy-selector-row">
          <CatalogChecks label="Evidencias de producto" helpId="evidenciasProducto" values={project.listaEvidenciasProducto} options={catalogs.EvidenciasProducto} onChange={(value) => update("listaEvidenciasProducto", value)} />
          <CatalogChecks label="Evidencias de desempeño" helpId="evidenciasDesempeno" values={project.listaEvidenciasDesempeno} options={catalogs.EvidenciasDesempeno} onChange={(value) => update("listaEvidenciasDesempeno", value)} />
        </div>
        <div className="legacy-selector-row">
          <CatalogSelect label="Espacio de presentación o entrega" helpId="modalidadMuestra" value={project.ModalidadMuestra} options={catalogs.ModalidadesMuestra} placeholder="Seleccionar espacio de presentación o entrega" onChange={(value) => update("ModalidadMuestra", value)} />
          <CatalogChecks label="Agenda CTeI+Ex" helpId="agendaCteiEx" values={project.listaAgendaCteiEx} options={catalogs.AgendaCTEIEx} onChange={(value) => update("listaAgendaCteiEx", value)} />
        </div>
        {detailVisible && <Field label="Información adicional de la presentación o entrega" helpId="informacionModalidad"><textarea value={project.detalleModalidadMuestra} onChange={(event) => update("detalleModalidadMuestra", event.target.value)} rows={4} maxLength={2000} placeholder={'Si tiene requerimientos específicos de montaje y logística que requiere para su curso indíquelos aquí, de lo contrario escriba N/A.\n\nSi su entrega es en aula abierta, cerrada o externa, indique fecha, hora y lugar.'} /></Field>}
      </div>
    </section>

    <section className="legacy-card">
      <div className="legacy-card-header">Asignación de equipos de estudiantes</div>
      <div className="legacy-card-body"><p className="legacy-muted">Registre los integrantes de cada equipo de estudiantes según como usted haya establecido la división de su curso. Deberá registrar un equipo por cada grupo de estudiantes, independientemente de que todos hagan el mismo proyecto o no.</p>
        {project.listaProyectos.map((team, index) => <LegacyTeamCard key={team.numeroProyecto} team={team} index={index} teams={project.listaProyectos} students={students} catalogs={catalogs} token={token} onUpdate={(patch) => updateTeam(index, patch)} onRemove={() => removeTeam(index)} />)}
        <button type="button" className="button success-button" onClick={addTeam}>+ Agregar equipo de estudiantes</button>
      </div>
    </section>

    <div className="legacy-submit"><label className="consent"><input type="checkbox" checked={project.autorizacionDatos} onChange={(event) => update("autorizacionDatos", event.target.checked)} /> <span>He leído y autorizo el tratamiento de los datos personales necesarios para registrar, organizar y divulgar la información de este Proyecto de Aula, de acuerdo con la <button type="button" className="inline-link" onClick={() => setPolicyOpen(true)}>política de tratamiento de datos</button>.</span></label>{message && <div className="alert success">{message}</div>}{error && <div className="alert error">{error}</div>}<button className="button primary save" disabled={busy} onClick={onSave}>{busy ? "Guardando..." : existing ? "Actualizar Proyecto de Aula" : "Guardar Registro"}</button></div>
    {policyOpen && <div className="help-backdrop" role="presentation" onClick={() => setPolicyOpen(false)}><div className="help-modal policy-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><div className="help-modal-header"><strong>Tratamiento de datos personales</strong><button type="button" onClick={() => setPolicyOpen(false)} aria-label="Cerrar">×</button></div><p>La Institución Universitaria Pascual Bravo tratará los datos personales suministrados en este formulario para registrar, organizar, gestionar y divulgar la información de los Proyectos de Aula, así como para elaborar las constancias relacionadas con estas actividades.</p><p>El tratamiento se realizará conforme a la normativa colombiana sobre protección de datos personales y a la política institucional vigente. El titular podrá ejercer sus derechos de conocer, actualizar, rectificar, solicitar la supresión de sus datos o retirar la autorización, cuando sea procedente, a través de los canales institucionales definidos.</p><p className="legacy-muted">La información detallada, los canales de atención y los demás derechos aplicables se encuentran en la política institucional de tratamiento de datos personales.</p></div></div>}
  </div>;
}

function LegacyTeamCard({ team, index, teams, students, catalogs, token, onUpdate, onRemove }: { team: ProyectoEquipo; index: number; teams: ProyectoEquipo[]; students: Estudiante[]; catalogs: Catalogos; token: string; onUpdate: (patch: Partial<ProyectoEquipo>) => void; onRemove: () => void }) {
  const options = students.map((student) => ({ id: student.identificacion || student.Identificacion || "", label: `${student.nombres || student.NombresDeEstudiante || ""} ${student.apellidos || student.ApellidosDeEstudiante || ""}`.trim() || student.identificacion || student.Identificacion || "" })).filter((student) => student.id);
  return <div className="legacy-team"><div className="legacy-team-header"><strong>Integrantes del equipo {index + 1} <HelpButton helpId="integrantesEquipo" text="Seleccione los estudiantes que realmente conforman este equipo de trabajo." /></strong><button type="button" className="button danger-button" onClick={onRemove}>Eliminar proyecto</button></div><StudentSelector options={options} teams={teams} teamIndex={index} onChange={(value) => onUpdate({ estudiantes: value })} /><Field label="Título del proyecto" helpId="tituloProyectoEquipo"><input value={team.titulo} onChange={(event) => onUpdate({ titulo: event.target.value })} placeholder="Ej: Diseño de una máquina trituradora" /></Field><CatalogChecks label="Ámbito de contextualización / articulación" helpId="contextoProyecto" values={team.contexto} options={catalogs.ContextoProyectos} onChange={(value) => onUpdate({ contexto: value })} /><Field label="¿Es un Proyecto de Aula (PA) o un Proyecto Integrador de Aula (PIA)?" helpId="tipoProyecto"><select value={team.esPia ? "PIA" : "PA"} onChange={(event) => onUpdate({ esPia: event.target.value === "PIA", integraciones: event.target.value === "PIA" ? team.integraciones : [] })}><option value="PA">PA</option><option value="PIA">PIA</option></select></Field>{team.esPia && <PiaSelector token={token} selected={team.integraciones} onChange={(value) => onUpdate({ integraciones: value })} />}</div>;
}

function IraSelector({ curriculum, values, onChange }: { curriculum: Curriculo | null; values: string[]; onChange: (value: string[]) => void }) {
  const [manual, setManual] = useState("");
  const keyFor = (ira: Ira, index: number) => String(ira.id ?? ira.indicador ?? ira.nombre ?? index);
  const labelFor = (ira: Ira) => String(ira.indicador ?? ira.nombre ?? ira.descripcion ?? ira.id ?? "IRA");
  const addManual = () => { const value = manual.trim(); if (value && !values.some((item) => item.toLowerCase() === value.toLowerCase())) onChange([...values, value]); setManual(""); };
  const options = (curriculum?.iras ?? []).map((ira, index) => ({ id: keyFor(ira, index), label: labelFor(ira) }));
  const manualValues = values.filter((value) => !options.some((option) => option.id === value));
  return <fieldset className="checks ira-section"><legend>Indicadores de Resultado de Aprendizaje (IRA) <HelpButton helpId="resultadosAprendizaje" text="Seleccione los indicadores asociados al proyecto. Si el currículo no tiene IRA disponibles, puede registrarlos manualmente." /></legend>{options.length ? <MultiSelectDropdown label="Seleccionar resultados de aprendizaje" options={options} values={values.filter((value) => options.some((option) => option.id === value))} onChange={(next) => onChange([...next, ...manualValues])} /> : <div className="ira-empty-alert"><strong>⚠️ No hay resultados de aprendizaje disponibles para este curso.</strong><small>Puede registrar manualmente los resultados de aprendizaje asociados al proyecto.</small></div>}{!options.length && <div className="manual-ira"><input value={manual} onChange={(event) => setManual(event.target.value)} placeholder="Escriba el resultado de aprendizaje" /><button type="button" className="button subtle" onClick={addManual}>+ Agregar</button></div>}{manualValues.map((value) => <span className="manual-chip" key={value}>{value}<button type="button" onClick={() => onChange(values.filter((item) => item !== value))} aria-label={`Eliminar IRA ${value}`}>×</button></span>)}</fieldset>;
}

function PiaSelector({ token, selected, onChange }: { token: string; selected: ProyectoEquipo["integraciones"]; onChange: (value: ProyectoEquipo["integraciones"]) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ idGrupo: string; asignatura: string; numeroGrupo: string; codigoCursoFuncional: string; nombresDeDocente: string; apellidosDeDocente: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = async () => { if (query.trim().length < 2) return; setBusy(true); setError(""); try { setResults((await api.searchCourses(token, query)).cursos); } catch (reason) { setError(reason instanceof Error ? reason.message : "No fue posible buscar cursos."); } finally { setBusy(false); } };
  const toggle = (course: typeof results[number], checked: boolean) => { const integration = { idGrupo: course.idGrupo, asignatura: course.asignatura, nombresDeDocente: course.nombresDeDocente, apellidosDeDocente: course.apellidosDeDocente }; onChange(checked ? [...selected, integration] : selected.filter((item) => item.idGrupo !== course.idGrupo)); };
  return <fieldset className="checks"><legend>Integración PIA <HelpButton helpId="integracionProyecto" text="Busque y seleccione el curso o estrategia institucional con el que el proyecto se articula." /></legend><div className="field-grid"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Código o asignatura" /><button type="button" className="button subtle" disabled={busy} onClick={() => void search()}>{busy ? "Buscando..." : "Buscar curso"}</button></div>{error && <small className="alert error">{error}</small>}{results.map((course) => <label key={course.idGrupo}><input type="checkbox" checked={selected.some((item) => item.idGrupo === course.idGrupo)} onChange={(event) => toggle(course, event.target.checked)} /> {course.codigoCursoFuncional} · {course.asignatura} · Grupo {course.numeroGrupo} · {course.nombresDeDocente} {course.apellidosDeDocente}</label>)}{selected.map((course) => <small key={course.idGrupo}>Seleccionado: {course.asignatura} ({course.idGrupo})</small>)}</fieldset>;
}

function MultiSelectDropdown({ label, options, values, onChange, disabledValues = [], emptyText = "No hay opciones disponibles." }: { label: string; options: Array<{ id: string; label: string }>; values: string[]; onChange: (value: string[]) => void; disabledValues?: string[]; emptyText?: string }) {
  const [open, setOpen] = useState(false);
  const selected = new Set(values);
  const disabled = new Set(disabledValues);
  return <div className={`multi-select ${open ? "open" : ""}`}><button type="button" className="multi-select-trigger" onClick={() => setOpen((current) => !current)} aria-expanded={open}><span>{values.length ? `${values.length} opciones seleccionadas` : label}</span><span aria-hidden="true">⌄</span></button>{open && <div className="multi-select-menu">{options.length ? options.map((option) => <label key={option.id} className={disabled.has(option.id) ? "disabled" : ""}><input type="checkbox" checked={selected.has(option.id)} disabled={disabled.has(option.id)} onChange={(event) => onChange(event.target.checked ? [...values, option.id] : values.filter((value) => value !== option.id))} />{option.label}</label>) : <small>{emptyText}</small>}</div>}</div>;
}

function HelpButton({ text, helpId }: { text: string; helpId?: string }) {
  const [open, setOpen] = useState(false);
  const help = helpId ? FORM_HELP[helpId] : undefined;
  return <><button type="button" className="help-button" onClick={() => setOpen(true)} aria-label={`Abrir ayuda${help?.titulo ? `: ${help.titulo}` : ""}`}>i</button>{open && <div className="help-backdrop" role="presentation" onClick={() => setOpen(false)}><div className="help-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><div className="help-modal-header"><strong>{help?.titulo ?? "Ayuda del formulario"}</strong><button type="button" onClick={() => setOpen(false)} aria-label="Cerrar ayuda">×</button></div>{help ? <div className="help-content" dangerouslySetInnerHTML={{ __html: help.contenido }} /> : <p>{text}</p>}</div></div>}</>;
}

function Field({ label, children, helpId }: { label: string; children: ReactNode; helpId?: string }) { return <label className="field-label"><span>{label} <HelpButton helpId={helpId} text={`Complete el campo ${label.toLowerCase()} con la información correspondiente al proyecto.`} /></span>{children}</label>; }
function CatalogSelect({ label, value, options, onChange, helpId, placeholder = "Selecciona..." }: { label: string; value: string; options: CatalogItem[]; onChange: (value: string) => void; helpId?: string; placeholder?: string }) { return <Field label={label} helpId={helpId}><select value={value} onChange={(event) => onChange(event.target.value)}><option value="">{placeholder}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.nombre}</option>)}</select></Field>; }
function CatalogChecks({ label, values, options, onChange, helpId }: { label: string; values: string[]; options: CatalogItem[]; onChange: (value: string[]) => void; helpId?: string }) { return <fieldset className="checks"><legend>{label} <HelpButton helpId={helpId} text={`Seleccione una o varias opciones para ${label.toLowerCase()}.`}/></legend><MultiSelectDropdown label={`Seleccionar ${label.toLowerCase()}`} options={options.map((option) => ({ id: option.id, label: option.nombre }))} values={values} onChange={onChange} /></fieldset>; }
