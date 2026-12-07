import { useCallback, useEffect, useRef, useState } from "react";
import { api, type StudentTeamSubmission } from "../../api";

export interface TeamSubmissionDraft {
  title: string;
  summary: string;
  conclusions: string;
}

export interface StudentSubmissionsState {
  submissions: StudentTeamSubmission[];
  drafts: Record<string, TeamSubmissionDraft>;
  refresh: (signal?: AbortSignal) => Promise<void>;
  updateDraft: (projectId: string, draft: TeamSubmissionDraft) => void;
  save: (projectId: string) => Promise<void>;
  isDirty: (projectId: string) => boolean;
  pendingCount: number;
  hasUnsavedChanges: boolean;
}

const emptyDraft: TeamSubmissionDraft = { title: "", summary: "", conclusions: "" };

const toDraft = (submission: TeamSubmissionDraft | null): TeamSubmissionDraft => submission ?? { ...emptyDraft };

const sameDraft = (left: TeamSubmissionDraft, right: TeamSubmissionDraft) =>
  left.title === right.title && left.summary === right.summary && left.conclusions === right.conclusions;

export function useStudentSubmissions(enabled: boolean, userId?: string): StudentSubmissionsState {
  const [submissions, setSubmissions] = useState<StudentTeamSubmission[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TeamSubmissionDraft>>({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, TeamSubmissionDraft>>({});
  const draftsRef = useRef(drafts);
  const savedDraftsRef = useRef(savedDrafts);
  const refreshGeneration = useRef(0);
  const savingProjects = useRef(new Map<string, Promise<void>>());
  const userIdRef = useRef(userId);

  const replaceDrafts = useCallback((next: Record<string, TeamSubmissionDraft>) => {
    draftsRef.current = next;
    setDrafts(next);
  }, []);

  const replaceSavedDrafts = useCallback((next: Record<string, TeamSubmissionDraft>) => {
    savedDraftsRef.current = next;
    setSavedDrafts(next);
  }, []);

  useEffect(() => {
    if (userIdRef.current === userId) return;
    userIdRef.current = userId;
    refreshGeneration.current += 1;
    replaceDrafts({});
    replaceSavedDrafts({});
    setSubmissions([]);
  }, [replaceDrafts, replaceSavedDrafts, userId]);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const requestGeneration = ++refreshGeneration.current;
      const requestUserId = userIdRef.current;
      const savedSubmissions = enabled ? await api.studentSubmissions(signal) : [];
      if (signal?.aborted || requestGeneration !== refreshGeneration.current || requestUserId !== userIdRef.current) {
        return;
      }

      const nextSavedDrafts = { ...savedDraftsRef.current };
      const nextDrafts = { ...draftsRef.current };
      for (const item of savedSubmissions) {
        const serverDraft = toDraft(item.submission);
        const currentDraft = nextDrafts[item.projectId];
        const previousSavedDraft = savedDraftsRef.current[item.projectId];
        const hasPendingChanges =
          currentDraft !== undefined &&
          previousSavedDraft !== undefined &&
          !sameDraft(currentDraft, previousSavedDraft);

        if (!hasPendingChanges) nextDrafts[item.projectId] = serverDraft;
        nextSavedDrafts[item.projectId] = serverDraft;
      }

      setSubmissions(savedSubmissions);
      replaceSavedDrafts(nextSavedDrafts);
      replaceDrafts(nextDrafts);
    },
    [enabled, replaceDrafts, replaceSavedDrafts]
  );

  const updateDraft = useCallback(
    (projectId: string, draft: TeamSubmissionDraft) => {
      if (!savedDraftsRef.current[projectId]) {
        replaceSavedDrafts({ ...savedDraftsRef.current, [projectId]: { ...emptyDraft } });
      }
      replaceDrafts({ ...draftsRef.current, [projectId]: draft });
    },
    [replaceDrafts, replaceSavedDrafts]
  );

  const save = useCallback(
    async (projectId: string) => {
      const draft = draftsRef.current[projectId];
      if (!draft) throw new Error("No hay una entrega cargada para guardar.");
      const currentSave = savingProjects.current.get(projectId);
      if (currentSave) {
        await currentSave;
        return;
      }

      refreshGeneration.current += 1;
      const requestUserId = userIdRef.current;
      const savedDraft = { ...draft };
      const saveRequest = api.saveStudentSubmission(projectId, savedDraft).then(() => {
        if (requestUserId !== userIdRef.current) return;
        refreshGeneration.current += 1;
        replaceSavedDrafts({ ...savedDraftsRef.current, [projectId]: savedDraft });
        setSubmissions((current) =>
          current.map((item) => (item.projectId === projectId ? { ...item, submission: savedDraft } : item))
        );
      });
      savingProjects.current.set(projectId, saveRequest);
      try {
        await saveRequest;
      } finally {
        if (savingProjects.current.get(projectId) === saveRequest) savingProjects.current.delete(projectId);
      }
    },
    [replaceSavedDrafts]
  );

  const isDirty = useCallback(
    (projectId: string) => {
      const draft = drafts[projectId];
      return draft !== undefined && !sameDraft(draft, savedDrafts[projectId] ?? emptyDraft);
    },
    [drafts, savedDrafts]
  );

  const pendingCount = Object.keys(drafts).filter(isDirty).length;

  return {
    submissions,
    drafts,
    refresh,
    updateDraft,
    save,
    isDirty,
    pendingCount,
    hasUnsavedChanges: pendingCount > 0
  };
}
