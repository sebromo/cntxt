import { useState, type Dispatch, type SetStateAction } from "react";
import type { Catalogos, Curriculo, Estudiante, Grupo, ProyectoEquipo, ProyectoPayload } from "@cntxt/shared";
import {
  CatalogChecks,
  CatalogSelect,
  Field,
  HelpButton,
  IraSelector,
  MultiSelectDropdown,
  PiaSelector,
  ProjectDropdownContext
} from "./ProjectFormControls";
import { blankTeam } from "./project-model";

function ProjectEditorV2({
  project,
  setProject,
  group,
  students,
  catalogs,
  curriculum,
  existing,
  isDraft,
  busy,
  message,
  error,
  onSave,
  onSaveDraft
}: {
  project: ProyectoPayload;
  setProject: Dispatch<SetStateAction<ProyectoPayload>>;
  group: Grupo;
  students: Estudiante[];
  catalogs: Catalogos;
  curriculum: Curriculo | null;
  existing: boolean;
  isDraft: boolean;
  busy: boolean;
  message: string;
  error: string;
  onSave: () => void;
  onSaveDraft: () => void;
}) {
  const update = <K extends keyof ProyectoPayload>(key: K, value: ProyectoPayload[K]) =>
    setProject((current) => ({ ...current, [key]: value }));
  const updateTeam = (index: number, patch: Partial<ProyectoEquipo>) =>
    setProject((current) => ({
      ...current,
      listaProyectos: current.listaProyectos.map((team, teamIndex) =>
        teamIndex === index ? { ...team, ...patch } : team
      )
    }));
  const options = students
    .map((student) => ({
      id: student.identificacion,
      label: `${student.nombres} ${student.apellidos}`.trim() || student.identificacion
    }))
    .filter((student) => student.id);
  const [policyOpen, setPolicyOpen] = useState(false);
  return (
    <div className="form-panel">
      <div className="editor-heading">
        <div>
          <h2>
            {isDraft ? "Continúa tu borrador" : existing ? "Actualiza el proyecto" : "Registro de proyecto de aula"}
          </h2>
          <p>
            {group.codigoCurso} / Grupo {group.numeroGrupo} - {group.nombreCurso || "Curso sin nombre"} ·{" "}
            {students.length} estudiantes matriculados
          </p>
        </div>
        <span className="status">
          {busy ? "Guardando" : isDraft ? "Borrador guardado" : existing ? "Enviado" : "Sin guardar"}
        </span>
      </div>
      <section className="legacy-card">
        <h3 className="legacy-card-header">Experiencia de aprendizaje planteada</h3>
        <div className="legacy-card-body">
          <Field label="Título de la experiencia de aprendizaje" helpId="nombreExperiencia">
            <input
              value={project.titulo}
              onChange={(event) => update("titulo", event.target.value)}
              placeholder="Ejemplo: Diseño de una máquina sostenible"
            />
          </Field>
          <Field label="Descripción de la experiencia de aprendizaje" helpId="descripcionExperiencia">
            <textarea
              value={project.enunciado}
              onChange={(event) => update("enunciado", event.target.value)}
              placeholder="Describa la experiencia, sus objetivos, actividades y resultados esperados."
              rows={5}
            />
          </Field>
          <div className="selector-row">
            <IraSelector
              curriculum={curriculum}
              values={project.listaIras}
              onChange={(value) => update("listaIras", value)}
            />
            <CatalogChecks
              label="Líneas de investigación"
              helpId="lineasInvestigacion"
              values={project.listaLineasInvest}
              options={catalogs.LineasInvestigacion}
              onChange={(value) => update("listaLineasInvest", value)}
            />
          </div>
          <div className="selector-row">
            <CatalogChecks
              label="Evidencias de producto"
              helpId="evidenciasProducto"
              values={project.listaEvidenciasProducto}
              options={catalogs.EvidenciasProducto}
              onChange={(value) => update("listaEvidenciasProducto", value)}
            />
            <CatalogChecks
              label="Evidencias de desempeño"
              helpId="evidenciasDesempeno"
              values={project.listaEvidenciasDesempeno}
              options={catalogs.EvidenciasDesempeno}
              onChange={(value) => update("listaEvidenciasDesempeno", value)}
            />
          </div>
          <div className="selector-row">
            <CatalogSelect
              label="Espacio de presentación o entrega"
              helpId="modalidadMuestra"
              placeholder="Seleccionar espacio de presentación o entrega"
              value={project.ModalidadMuestra}
              options={catalogs.ModalidadesMuestra}
              onChange={(value) => update("ModalidadMuestra", value)}
            />
            <CatalogChecks
              label="Agenda CTeI+Ex"
              helpId="agendaCteiEx"
              values={project.listaAgendaCteiEx}
              options={catalogs.AgendaCTEIEx}
              onChange={(value) => update("listaAgendaCteiEx", value)}
            />
          </div>
          {project.ModalidadMuestra && (
            <Field label="Información adicional de la presentación o entrega" helpId="informacionModalidad">
              <textarea
                value={project.detalleModalidadMuestra}
                onChange={(event) => update("detalleModalidadMuestra", event.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="Si tiene requerimientos específicos de montaje y logística que requiere para su curso indíquelos aquí, de lo contrario escriba N/A. Si su entrega es en aula abierta, cerrada o externa, indique fecha, hora y lugar."
              />
            </Field>
          )}
        </div>
      </section>
      <section className="legacy-card">
        <h3 className="legacy-card-header">Asignación de equipos de estudiantes</h3>
        <div className="legacy-card-body">
          <p className="helper-copy">
            Registre los integrantes de cada equipo de estudiantes según como usted haya establecido la división de su
            curso. Deberá registrar un equipo por cada grupo de estudiantes, independientemente de que todos hagan el
            mismo proyecto o no.
          </p>
          {project.listaProyectos.map((team, index) => (
            <div className="team" key={team.numeroProyecto}>
              <div className="team-title">
                <span>
                  Integrantes del equipo {team.numeroProyecto}{" "}
                  <HelpButton
                    helpId="integrantesEquipo"
                    text="Seleccione los estudiantes que realmente conforman este equipo de trabajo."
                  />
                </span>
                <button
                  type="button"
                  className="button danger"
                  onClick={() =>
                    update(
                      "listaProyectos",
                      project.listaProyectos.filter((_, teamIndex) => teamIndex !== index)
                    )
                  }
                >
                  Eliminar proyecto
                </button>
              </div>
              <StudentSelector
                options={options}
                teams={project.listaProyectos}
                teamIndex={index}
                onChange={(value) => updateTeam(index, { estudiantes: value })}
              />
              <Field label="Título del proyecto del equipo" helpId="tituloProyectoEquipo">
                <input
                  value={team.titulo}
                  onChange={(event) => updateTeam(index, { titulo: event.target.value })}
                  placeholder="Ej: Diseño de una máquina trituradora"
                />
              </Field>
              <CatalogChecks
                label="Ámbito de contextualización / articulación"
                helpId="contextoProyecto"
                values={team.contexto}
                options={catalogs.ContextoProyectos}
                onChange={(value) => updateTeam(index, { contexto: value })}
              />
              <Field label="¿Es un Proyecto de Aula (PA) o un Proyecto Integrador de Aula (PIA)?" helpId="tipoProyecto">
                <select
                  value={team.esPia ? "PIA" : "PA"}
                  onChange={(event) =>
                    updateTeam(index, {
                      esPia: event.target.value === "PIA",
                      integraciones: event.target.value === "PIA" ? team.integraciones : []
                    })
                  }
                >
                  <option value="">Seleccionar tipo de proyecto</option>
                  <option value="PA">PA</option>
                  <option value="PIA">PIA</option>
                </select>
              </Field>
              {team.esPia && (
                <PiaSelector
                  selected={team.integraciones}
                  onChange={(value) => updateTeam(index, { integraciones: value })}
                />
              )}
            </div>
          ))}
          <button
            type="button"
            className="button success-button"
            onClick={() =>
              update("listaProyectos", [...project.listaProyectos, blankTeam(project.listaProyectos.length + 1)])
            }
          >
            + Agregar equipo de estudiantes
          </button>
        </div>
      </section>
      <div className="consent-area">
        <label className="consent">
          <input
            type="checkbox"
            checked={project.autorizacionDatos}
            onChange={(event) => update("autorizacionDatos", event.target.checked)}
          />{" "}
          He leído y autorizo el tratamiento de los datos personales necesarios para registrar, organizar y divulgar la
          información de este Proyecto de Aula, de acuerdo con la{" "}
          <button type="button" className="policy-link" onClick={() => setPolicyOpen(true)}>
            política de tratamiento de datos
          </button>
          .
        </label>
        {!project.autorizacionDatos && (
          <p className="helper-copy">
            Puedes guardar el borrador sin esta autorización. Para proteger los datos, no se guardarán estudiantes ni
            sus asignaciones hasta que autorices su tratamiento.
          </p>
        )}
        {message && (
          <div className="alert success" role="status">
            {message}
          </div>
        )}
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <div className="save-actions">
          <button className="button subtle save" disabled={busy} onClick={onSaveDraft}>
            {busy ? "Guardando..." : "Guardar borrador"}
          </button>
          <button className="button primary save" disabled={busy} onClick={onSave}>
            {busy
              ? "Guardando..."
              : isDraft
                ? "Finalizar proyecto"
                : existing
                  ? "Actualizar proyecto"
                  : "Guardar Registro"}
          </button>
        </div>
      </div>
      {policyOpen && (
        <div className="help-backdrop" role="presentation" onClick={() => setPolicyOpen(false)}>
          <div
            className="help-modal policy-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="help-modal-header">
              <strong>Tratamiento de datos personales</strong>
              <button type="button" onClick={() => setPolicyOpen(false)} aria-label="Cerrar">
                ×
              </button>
            </div>
            <p>
              La Institución Universitaria Pascual Bravo tratará los datos personales suministrados en este formulario
              para registrar, organizar, gestionar y divulgar la información de los Proyectos de Aula, así como para
              elaborar las constancias relacionadas con estas actividades.
            </p>
            <p>
              El tratamiento se realizará conforme a la normativa colombiana sobre protección de datos personales y a la
              política institucional vigente. El titular podrá ejercer sus derechos de conocer, actualizar, rectificar,
              solicitar la supresión de sus datos o retirar la autorización, cuando sea procedente, a través de los
              canales institucionales definidos.
            </p>
            <p className="legacy-muted">
              La información detallada, los canales de atención y los demás derechos aplicables se encuentran en la
              política institucional de tratamiento de datos personales.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function StudentSelector({
  options,
  teams,
  teamIndex,
  onChange
}: {
  options: Array<{ id: string; label: string }>;
  teams: ProyectoEquipo[];
  teamIndex: number;
  onChange: (value: ProyectoEquipo["estudiantes"]) => void;
}) {
  const selected = new Set(teams[teamIndex]?.estudiantes.map((student) => student.identificacion) ?? []);
  const assignedElsewhere = new Set(
    teams.flatMap((team, index) =>
      index === teamIndex ? [] : team.estudiantes.map((student) => student.identificacion)
    )
  );
  return (
    <MultiSelectDropdown
      label="Integrantes del equipo"
      options={options}
      values={[...selected]}
      disabledValues={[...assignedElsewhere]}
      onChange={(value) => {
        const next = new Set(value);
        onChange(
          [...next].map((identificacion) => ({
            identificacion,
            equipoNumero: teams[teamIndex]?.numeroProyecto ?? teamIndex + 1
          }))
        );
      }}
      emptyText="No hay estudiantes disponibles."
    />
  );
}

export function ProjectEditorWithFeatures({
  project,
  setProject,
  group,
  students,
  catalogs,
  curriculum,
  existing,
  isDraft,
  busy,
  message,
  error,
  onSave,
  onSaveDraft
}: {
  project: ProyectoPayload;
  setProject: Dispatch<SetStateAction<ProyectoPayload>>;
  group: Grupo;
  students: Estudiante[];
  catalogs: Catalogos;
  curriculum: Curriculo | null;
  existing: boolean;
  isDraft: boolean;
  busy: boolean;
  message: string;
  error: string;
  onSave: () => void;
  onSaveDraft: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <ProjectDropdownContext.Provider value={{ openId, setOpenId }}>
      <ProjectEditorV2
        project={project}
        setProject={setProject}
        group={group}
        students={students}
        catalogs={catalogs}
        curriculum={curriculum}
        existing={existing}
        isDraft={isDraft}
        busy={busy}
        message={message}
        error={error}
        onSave={onSave}
        onSaveDraft={onSaveDraft}
      />
    </ProjectDropdownContext.Provider>
  );
}
