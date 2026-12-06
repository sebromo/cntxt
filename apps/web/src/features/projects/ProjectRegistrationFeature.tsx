import { useState } from "react";
import type { Catalogos, ContextoResponse, Grupo, ProyectoBorradorResumen } from "@cntxt/shared";
import type { SiteAccess } from "../../api";
import { ProjectEditorWithFeatures } from "./ProjectEditor";
import { useProjectWorkflow } from "./useProjectWorkflow";

interface ProjectRegistrationFeatureProps {
  authenticated: boolean;
  siteAccess: SiteAccess | null;
  context: ContextoResponse | null;
  catalogs: Catalogos | null;
  contextLoading: boolean;
  contextError: string;
  onLogout: () => void;
}

export function ProjectRegistrationFeature({
  authenticated,
  siteAccess,
  context,
  catalogs,
  contextLoading,
  contextError,
  onLogout
}: ProjectRegistrationFeatureProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const {
    group,
    students,
    curriculum,
    project,
    setProject,
    existingProject,
    draftVersion,
    drafts,
    draftsLoading,
    chooseGroup,
    save,
    saveDraft
  } = useProjectWorkflow({
    authenticated,
    siteAccess,
    context,
    catalogs,
    setBusy,
    setError,
    setMessage
  });

  if (!context || !catalogs) {
    return (
      <ProjectLoading
        text={contextLoading ? "Cargando los grupos asignados..." : "No fue posible cargar los grupos asignados."}
        error={contextError}
        onLogout={onLogout}
      />
    );
  }

  return (
    <>
      <section className="identity">
        <div>
          <span className="label">Nombre</span>
          <strong>
            {`${context.docente.nombreDocente} ${context.docente.apellidoDocente}`.trim() || "Usuario institucional"}
          </strong>
        </div>
        <div>
          <span className="label">Cuenta</span>
          <strong>{context.docente.emailDocenteInstitucional}</strong>
        </div>
      </section>
      <main className="workspace">
        <aside className="group-list">
          <div className="section-heading">
            <span className="eyebrow">MIS GRUPOS</span>
            <span className="count">{context.grupos.length}</span>
          </div>
          {context.grupos.map((item) => (
            <button
              key={item.idGrupo}
              className={`group-card ${group?.idGrupo === item.idGrupo ? "selected" : ""}`}
              onClick={() => void chooseGroup(item)}
            >
              <span>{item.codigoCurso}</span>
              <strong>{item.nombreCurso || "Curso sin nombre"}</strong>
              <small>Grupo {item.numeroGrupo}</small>
              {drafts.some((draft) => draft.idGrupo === item.idGrupo) && (
                <small className="draft-badge">Borrador guardado</small>
              )}
            </button>
          ))}
        </aside>
        <section className="editor">
          {!group ? (
            <EmptyState
              drafts={drafts}
              groups={context.grupos}
              loading={draftsLoading}
              message={message}
              error={error}
              onOpenDraft={(selected) => void chooseGroup(selected)}
            />
          ) : (
            <ProjectEditorWithFeatures
              project={project}
              setProject={setProject}
              group={group}
              students={students}
              catalogs={catalogs}
              curriculum={curriculum}
              existing={existingProject}
              isDraft={draftVersion !== null}
              busy={busy}
              message={message}
              error={error}
              onSave={() => void save()}
              onSaveDraft={() => void saveDraft()}
            />
          )}
        </section>
      </main>
    </>
  );
}

function ProjectLoading({ text, error, onLogout }: { text: string; error: string; onLogout: () => void }) {
  return (
    <div className="loading">
      <span className="eyebrow">CNTXT</span>
      <h2>{text}</h2>
      {error && <div className="alert error">{error}</div>}
      <button className="button subtle" onClick={onLogout}>
        Volver al acceso
      </button>
    </div>
  );
}

function EmptyState({
  drafts,
  groups,
  loading,
  message,
  error,
  onOpenDraft
}: {
  drafts: ProyectoBorradorResumen[];
  groups: Grupo[];
  loading: boolean;
  message: string;
  error: string;
  onOpenDraft: (group: Grupo) => void;
}) {
  return (
    <div className="empty">
      <span className="eyebrow">INICIO</span>
      {groups.length === 0 ? (
        <>
          <h2>No se identificaron cursos para esta cuenta.</h2>
          <p>
            Si debería aparecer un curso para tu nombre y correo institucional, contacta al administrador académico.
          </p>
        </>
      ) : (
        <>
          <h2>Elige un grupo para abrir su proyecto de aula.</h2>
          <p>La matrícula, el currículo y los catálogos se cargarán al seleccionar un grupo.</p>
        </>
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
      {loading && <p>Buscando borradores...</p>}
      {!loading && drafts.length > 0 && (
        <section className="draft-list" aria-labelledby="draft-list-title">
          <h3 id="draft-list-title">Borradores para continuar</h3>
          {drafts.map((draft) => {
            const group = groups.find((item) => item.idGrupo === draft.idGrupo);
            if (!group) return null;
            return (
              <button className="draft-card" key={draft.idGrupo} onClick={() => onOpenDraft(group)}>
                <span className="draft-badge">Borrador</span>
                <strong>{draft.titulo.trim() || "Proyecto sin título"}</strong>
                <small>
                  {group.codigoCurso} · {group.nombreCurso} · Grupo {group.numeroGrupo}
                </small>
                <small>Guardado: {new Date(draft.fechaActualizacion).toLocaleString()}</small>
                <span className="draft-resume">Continuar proyecto →</span>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}
