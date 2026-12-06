import { useState } from "react";
import { api, type StudentTeamSubmission } from "../../api";

export interface TeamSubmissionDraft {
  title: string;
  summary: string;
  conclusions: string;
}

export function useStudentSubmissions(enabled: boolean) {
  const [submissions, setSubmissions] = useState<StudentTeamSubmission[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TeamSubmissionDraft>>({});

  const refresh = async () => {
    const savedSubmissions = enabled ? await api.studentSubmissions() : [];
    setSubmissions(savedSubmissions);
    setDrafts(
      Object.fromEntries(
        savedSubmissions.map((item) => [item.projectId, item.submission ?? { title: "", summary: "", conclusions: "" }])
      )
    );
  };

  const updateDraft = (projectId: string, draft: TeamSubmissionDraft) => {
    setDrafts((current) => ({ ...current, [projectId]: draft }));
  };

  const save = async (projectId: string) => {
    const draft = drafts[projectId];
    if (!draft) throw new Error("No hay una entrega cargada para guardar.");
    await api.saveStudentSubmission(projectId, draft);
    await refresh();
  };

  return { submissions, drafts, refresh, updateDraft, save };
}
