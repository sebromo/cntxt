import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { Catalogos, ContextoResponse } from "@cntxt/shared";
import { api, type SiteAccess } from "../../api";

interface AcademicDataWorkspaceOptions {
  authenticated: boolean;
  siteAccess: SiteAccess | null;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
}

export const useTeacherWorkspace = ({ authenticated, siteAccess, setBusy, setError }: AcademicDataWorkspaceOptions) => {
  const [context, setContext] = useState<ContextoResponse | null>(null);
  const [catalogs, setCatalogs] = useState<Catalogos | null>(null);

  useEffect(() => {
    if (!authenticated || !siteAccess) {
      setContext(null);
      setCatalogs(null);
      return;
    }

    const needsTeacherContext =
      siteAccess.permissions.includes("project.register") || siteAccess.permissions.includes("project.evaluate");
    if (!needsTeacherContext) {
      setContext(null);
      setCatalogs(null);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setBusy(true);
    Promise.all([
      api.context(controller.signal),
      siteAccess.permissions.includes("project.register") ? api.catalogs(controller.signal) : Promise.resolve(null)
    ])
      .then(([loadedContext, loadedCatalogs]) => {
        if (!active) return;
        setContext(loadedContext);
        setCatalogs(loadedCatalogs);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "No fue posible cargar el contexto.");
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [authenticated, siteAccess, setBusy, setError]);

  return { context, catalogs };
};
