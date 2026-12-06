import { useEffect, useState } from "react";
import { api } from "../../api";

type Row = Record<string, unknown>;

const valueOf = (row: Row, key: string): string => String(row[key] ?? "");
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "No fue posible completar la operación.";

export function IdentityLinksWorkspace({
  setError,
  setNotice
}: {
  setError: (value: string) => void;
  setNotice: (value: string) => void;
}) {
  const [teachers, setTeachers] = useState<Row[]>([]);
  const [identities, setIdentities] = useState<Row[]>([]);
  const [teacherId, setTeacherId] = useState("");
  const [authUserId, setAuthUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const result = await api.teacherLinks();
    setTeachers(result.teachers);
    setIdentities(result.identities);
  };
  useEffect(() => {
    void load().catch((reason: unknown) => setError(errorMessage(reason)));
  }, []);
  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="admin-two-column admin-content">
      <section className="admin-section">
        <div className="admin-section-title">
          <h3>Vínculos existentes</h3>
          <button
            className="button subtle"
            onClick={() => void load().catch((reason: unknown) => setError(errorMessage(reason)))}
          >
            Actualizar
          </button>
        </div>
        <div className="admin-list">
          {teachers
            .filter((teacher) => teacher.auth_user_id)
            .map((teacher) => (
              <div className="admin-list-row" key={valueOf(teacher, "id")}>
                <strong>
                  {valueOf(teacher, "first_name")} {valueOf(teacher, "last_name")}
                </strong>
                <span>
                  {valueOf(teacher, "id")} · {valueOf(teacher, "institutional_email")}
                </span>
                <small>Cuenta: {valueOf(teacher, "auth_user_id")}</small>
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api.unlinkTeacher(valueOf(teacher, "id"));
                      await load();
                      setNotice("Vínculo docente retirado.");
                    })
                  }
                >
                  Desvincular
                </button>
              </div>
            ))}
        </div>
      </section>
      <section className="admin-section">
        <h3>Vincular identidad verificada</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await api.linkTeacher(teacherId, authUserId);
              await load();
              setTeacherId("");
              setAuthUserId("");
              setNotice("Identidad vinculada al docente.");
            });
          }}
        >
          <label className="field-label">
            Docente
            <select required value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>
              <option value="">Seleccionar docente sin vínculo</option>
              {teachers
                .filter((teacher) => !teacher.auth_user_id)
                .map((teacher) => (
                  <option key={valueOf(teacher, "id")} value={valueOf(teacher, "id")}>
                    {valueOf(teacher, "first_name")} {valueOf(teacher, "last_name")} · {valueOf(teacher, "id")}
                  </option>
                ))}
            </select>
          </label>
          <label className="field-label">
            Cuenta Better Auth verificada
            <select required value={authUserId} onChange={(event) => setAuthUserId(event.target.value)}>
              <option value="">Seleccionar cuenta sin vínculo</option>
              {identities.map((identity) => (
                <option key={valueOf(identity, "id")} value={valueOf(identity, "id")}>
                  {valueOf(identity, "email")} · {valueOf(identity, "name")}
                </option>
              ))}
            </select>
          </label>
          <button className="button primary" type="submit" disabled={busy || !teacherId || !authUserId}>
            Confirmar vínculo
          </button>
        </form>
      </section>
    </div>
  );
}
