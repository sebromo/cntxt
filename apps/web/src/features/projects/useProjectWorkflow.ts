import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  Catalogos,
  ContextoResponse,
  Curriculo,
  Estudiante,
  Grupo,
  ProyectoAula,
  ProyectoBorradorResumen,
  ProyectoPayload
} from "@cntxt/shared";
import { api, ApiClientError, type SiteAccess } from "../../api";
import { blankTeam } from "./project-model";

const emptyPayload = (idGrupo: string): ProyectoPayload => ({
  idGrupo,
  autorizacionDatos: false,
  titulo: "",
  enunciado: "",
  listaIras: [],
  listaEvidenciasProducto: [],
  listaEvidenciasDesempeno: [],
  ModalidadMuestra: "",
  detalleModalidadMuestra: "",
  listaLineasInvest: [],
  listaAgendaCteiEx: [],
  listaProyectos: [blankTeam(1)]
});

const toPayload = (project: ProyectoAula): ProyectoPayload => ({
  idGrupo: project.idGrupo,
  expectedVersion: project.version,
  autorizacionDatos: project.autorizacionDatos,
  titulo: project.titulo,
  enunciado: project.enunciado,
  listaIras: project.listaIras,
  listaEvidenciasProducto: project.listaEvidenciasProducto,
  listaEvidenciasDesempeno: project.listaEvidenciasDesempeno,
  ModalidadMuestra: project.ModalidadMuestra,
  detalleModalidadMuestra: project.detalleModalidadMuestra,
  listaLineasInvest: project.listaLineasInvest,
  listaAgendaCteiEx: project.listaAgendaCteiEx,
  listaProyectos: project.listaProyectos
});

interface ProjectWorkflowOptions {
  authenticated: boolean;
  siteAccess: SiteAccess | null;
  context: ContextoResponse | null;
  catalogs: Catalogos | null;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setMessage: Dispatch<SetStateAction<string>>;
}

export const useProjectWorkflow = ({
  authenticated,
  siteAccess,
  context,
  catalogs,
  setBusy,
  setError,
  setMessage
}: ProjectWorkflowOptions) => {
  const [group, setGroup] = useState<Grupo | null>(null);
  const [students, setStudents] = useState<Estudiante[]>([]);
  const [curriculum, setCurriculum] = useState<Curriculo | null>(null);
  const [project, setProject] = useState<ProyectoPayload>(() => emptyPayload(""));
  const [existingProject, setExistingProject] = useState(false);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<ProyectoBorradorResumen[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const localDraftChanges = useRef(new Map<string, ProyectoBorradorResumen | null>());

  useEffect(() => {
    if (!authenticated || !siteAccess?.permissions.includes("project.register")) return;
    setDraftsLoading(true);
    api
      .drafts()
      .then((loadedDrafts) => {
        const draftsByGroup = new Map(loadedDrafts.map((draft) => [draft.idGrupo, draft]));
        for (const [groupId, localDraft] of localDraftChanges.current) {
          if (localDraft) draftsByGroup.set(groupId, localDraft);
          else draftsByGroup.delete(groupId);
        }
        setDrafts([...draftsByGroup.values()]);
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No fue posible cargar los borradores.")
      )
      .finally(() => setDraftsLoading(false));
  }, [authenticated, siteAccess, setError]);

  const chooseGroup = async (selected: Grupo) => {
    if (!authenticated || !catalogs) return;
    setGroup(selected);
    setStudents([]);
    setCurriculum(null);
    setDraftVersion(null);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const [studentsResult, curriculumResult, projectResult] = await Promise.allSettled([
        api.students(selected.idGrupo),
        api.curriculum(selected.codigoCurso),
        api.project(selected.idGrupo)
      ]);
      if (studentsResult.status === "fulfilled") setStudents(studentsResult.value.estudiantes);
      if (curriculumResult.status === "fulfilled") setCurriculum(curriculumResult.value);
      if (projectResult.status === "fulfilled") {
        const savedProject = projectResult.value.proyecto;
        const draft = projectResult.value.borrador;
        const payload = draft?.payload ?? (savedProject ? toPayload(savedProject) : emptyPayload(selected.idGrupo));
        setExistingProject(savedProject !== null);
        setDraftVersion(draft?.version ?? null);
        setProject(savedProject ? { ...payload, expectedVersion: savedProject.version } : payload);
      } else {
        setExistingProject(false);
        setDraftVersion(null);
        setProject(emptyPayload(selected.idGrupo));
      }
      const missingCurriculum =
        curriculumResult.status === "rejected" &&
        curriculumResult.reason instanceof ApiClientError &&
        curriculumResult.reason.code === "CURRICULUM_NOT_FOUND";
      const failures = [studentsResult, projectResult].filter(
        (result): result is PromiseRejectedResult => result.status === "rejected"
      );
      const curriculumFailure =
        curriculumResult.status === "rejected" && !missingCurriculum ? curriculumResult : undefined;
      const reason = failures[0]?.reason ?? curriculumFailure?.reason;
      if (reason) {
        setError(reason instanceof Error ? reason.message : "No fue posible cargar todos los datos del grupo.");
      }
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!authenticated) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.saveProject(project);
      setProject((current) => ({ ...current, expectedVersion: saved.version }));
      setExistingProject(true);
      setDraftVersion(null);
      localDraftChanges.current.set(project.idGrupo, null);
      setDrafts((current) => current.filter((draft) => draft.idGrupo !== project.idGrupo));
      setMessage(`Proyecto ${saved.idProyectoAula} ${saved.actualizado ? "actualizado" : "creado"}.`);
    } catch (reason) {
      if (reason instanceof ApiClientError && reason.status === 422) setError(reason.message);
      else setError(reason instanceof Error ? reason.message : "No fue posible guardar el proyecto.");
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!authenticated || !group) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.saveDraft(project, draftVersion ?? undefined);
      const payload = {
        ...saved.payload,
        ...(project.expectedVersion === undefined ? {} : { expectedVersion: project.expectedVersion })
      };
      setProject(payload);
      setDraftVersion(saved.version);
      const savedDraft = {
        idGrupo: group.idGrupo,
        titulo: saved.payload.titulo,
        fechaActualizacion: saved.fechaActualizacion
      };
      localDraftChanges.current.set(group.idGrupo, savedDraft);
      setDrafts((current) => [savedDraft, ...current.filter((draft) => draft.idGrupo !== group.idGrupo)]);
      setMessage("Borrador guardado. Puedes retomarlo desde esta página.");
      setGroup(null);
      setStudents([]);
      setCurriculum(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible guardar el borrador.");
    } finally {
      setBusy(false);
    }
  };

  return {
    context,
    catalogs,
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
  };
};
