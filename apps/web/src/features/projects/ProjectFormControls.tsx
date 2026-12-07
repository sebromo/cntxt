import {
  createContext,
  useContext,
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type SetStateAction
} from "react";
import type { CatalogItem, CursoIntegracion, Curriculo, Ira, ProyectoEquipo } from "@cntxt/shared";
import { api } from "../../api";
import { FORM_HELP } from "../../formHelp";
import { AccessibleDialog } from "../../components/AccessibleDialog";

export const ProjectDropdownContext = createContext<{
  openId: string | null;
  setOpenId: Dispatch<SetStateAction<string | null>>;
} | null>(null);

export function IraSelector({
  curriculum,
  values,
  onChange
}: {
  curriculum: Curriculo | null;
  values: string[];
  onChange: (value: string[]) => void;
}) {
  const [manual, setManual] = useState("");
  const keyFor = (ira: Ira, index: number) => String(ira.id ?? ira.indicador ?? ira.nombre ?? index);
  const labelFor = (ira: Ira) => {
    const hierarchy = [ira.uraNombre, ira.eraNombre, ira.codigo].filter(Boolean).join(" · ");
    const indicator = ira.indicador ?? ira.nombre ?? ira.descripcion ?? "";
    return [hierarchy, indicator].filter(Boolean).join(" — ") || String(ira.id ?? "IRA");
  };
  const addManual = () => {
    const value = manual.trim();
    if (value && !values.some((item) => item.toLowerCase() === value.toLowerCase())) onChange([...values, value]);
    setManual("");
  };
  const options = (curriculum?.iras ?? []).map((ira, index) => ({ id: keyFor(ira, index), label: labelFor(ira) }));
  const manualValues = values.filter((value) => !options.some((option) => option.id === value));
  return (
    <fieldset className="checks ira-section">
      <legend>
        Indicadores de Resultado de Aprendizaje (IRA){" "}
        <HelpButton
          helpId="resultadosAprendizaje"
          text="Seleccione los indicadores asociados al proyecto. Si el currículo no tiene IRA disponibles, puede registrarlos manualmente."
        />
      </legend>
      {options.length ? (
        <MultiSelectDropdown
          label="Seleccionar resultados de aprendizaje"
          options={options}
          values={values.filter((value) => options.some((option) => option.id === value))}
          onChange={(next) => onChange([...next, ...manualValues])}
        />
      ) : (
        <div className="ira-empty-alert">
          <strong>⚠️ No hay resultados de aprendizaje disponibles para este curso.</strong>
          <small>Puede registrar manualmente los resultados de aprendizaje asociados al proyecto.</small>
        </div>
      )}
      {!options.length && (
        <div className="manual-ira">
          <input
            value={manual}
            onChange={(event) => setManual(event.target.value)}
            placeholder="Escriba el resultado de aprendizaje"
          />
          <button type="button" className="button subtle" onClick={addManual}>
            + Agregar
          </button>
        </div>
      )}
      {manualValues.map((value) => (
        <span className="manual-chip" key={value}>
          {value}
          <button
            type="button"
            onClick={() => onChange(values.filter((item) => item !== value))}
            aria-label={`Eliminar IRA ${value}`}
          >
            ×
          </button>
        </span>
      ))}
    </fieldset>
  );
}

export function PiaSelector({
  selected,
  onChange
}: {
  selected: ProyectoEquipo["integraciones"];
  onChange: (value: ProyectoEquipo["integraciones"]) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CursoIntegracion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = async () => {
    if (query.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      setResults((await api.searchCourses(query)).cursos);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible buscar cursos.");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (course: CursoIntegracion, checked: boolean) => {
    const integration = {
      idGrupo: course.idGrupo,
      nombreCurso: course.nombreCurso,
      nombreDocente: course.nombreDocente,
      apellidoDocente: course.apellidoDocente
    };
    onChange(checked ? [...selected, integration] : selected.filter((item) => item.idGrupo !== course.idGrupo));
  };
  return (
    <fieldset className="checks">
      <legend>
        Integración PIA{" "}
        <HelpButton
          helpId="integracionProyecto"
          text="Busque y seleccione el curso o estrategia institucional con el que el proyecto se articula."
        />
      </legend>
      <div className="field-grid">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Código o curso" />
        <button type="button" className="button subtle" disabled={busy} onClick={() => void search()}>
          {busy ? "Buscando..." : "Buscar curso"}
        </button>
      </div>
      {error && <small className="alert error">{error}</small>}
      {results.map((course) => (
        <label key={course.idGrupo}>
          <input
            type="checkbox"
            checked={selected.some((item) => item.idGrupo === course.idGrupo)}
            onChange={(event) => toggle(course, event.target.checked)}
          />{" "}
          {course.codigoCursoFuncional} · {course.nombreCurso} · Grupo {course.numeroGrupo} · {course.nombreDocente}{" "}
          {course.apellidoDocente}
        </label>
      ))}
      {selected.map((course) => (
        <small key={course.idGrupo}>
          Seleccionado: {course.nombreCurso} ({course.idGrupo})
        </small>
      ))}
    </fieldset>
  );
}

export function MultiSelectDropdown({
  label,
  options,
  values,
  onChange,
  disabledValues = [],
  emptyText = "No hay opciones disponibles."
}: {
  label: string;
  options: Array<{ id: string; label: string }>;
  values: string[];
  onChange: (value: string[]) => void;
  disabledValues?: string[];
  emptyText?: string;
}) {
  const dropdown = useContext(ProjectDropdownContext);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const open = dropdown?.openId === menuId;
  const selected = new Set(values);
  const disabled = new Set(disabledValues);
  const setOpen = (next: boolean) => {
    if (!dropdown) throw new Error("MultiSelectDropdown must be rendered inside ProjectEditorWithFeatures.");
    dropdown.setOpenId(next ? menuId : null);
  };
  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  if (!dropdown) throw new Error("MultiSelectDropdown must be rendered inside ProjectEditorWithFeatures.");
  return (
    <div className={`multi-select ${open ? "open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="multi-select-trigger"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${label}${values.length ? `: ${values.length} seleccionadas` : ""}`}
      >
        <span>{values.length ? `${values.length} opciones seleccionadas` : label}</span>
        <span className="multi-select-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className="multi-select-menu" id={menuId} role="group" aria-label={label}>
          {options.length ? (
            options.map((option) => (
              <label key={option.id} className={disabled.has(option.id) ? "disabled" : ""}>
                <input
                  type="checkbox"
                  checked={selected.has(option.id)}
                  disabled={disabled.has(option.id)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked ? [...values, option.id] : values.filter((value) => value !== option.id)
                    )
                  }
                />
                {option.label}
              </label>
            ))
          ) : (
            <small>{emptyText}</small>
          )}
        </div>
      )}
    </div>
  );
}

export function HelpButton({ text, helpId }: { text: string; helpId?: string }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const help = helpId ? FORM_HELP[helpId] : undefined;
  return (
    <>
      <button
        type="button"
        className="help-button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`i, abrir ayuda${help?.titulo ? `: ${help.titulo}` : ""}`}
      >
        i
      </button>
      {open && (
        <AccessibleDialog labelledBy={titleId} className="help-modal" onClose={() => setOpen(false)}>
          <div className="help-modal-header">
            <strong id={titleId}>{help?.titulo ?? "Ayuda del formulario"}</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="× Cerrar ayuda">
              ×
            </button>
          </div>
          {help ? <div className="help-content" dangerouslySetInnerHTML={{ __html: help.contenido }} /> : <p>{text}</p>}
        </AccessibleDialog>
      )}
    </>
  );
}

export function Field({
  label,
  children,
  helpId
}: {
  label: string;
  children: ReactElement<{ id?: string }>;
  helpId?: string;
}) {
  const controlId = useId();
  return (
    <div className="field-label">
      <div className="field-label-heading">
        <label htmlFor={children.props.id ?? controlId}>{label}</label>
        <HelpButton
          helpId={helpId}
          text={`Complete el campo ${label.toLowerCase()} con la información correspondiente al proyecto.`}
        />
      </div>
      {cloneElement(children, { id: children.props.id ?? controlId })}
    </div>
  );
}
export function CatalogSelect({
  label,
  value,
  options,
  onChange,
  helpId,
  placeholder = "Selecciona..."
}: {
  label: string;
  value: string;
  options: CatalogItem[];
  onChange: (value: string) => void;
  helpId?: string;
  placeholder?: string;
}) {
  return (
    <Field label={label} helpId={helpId}>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.nombre}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function CatalogChecks({
  label,
  values,
  options,
  onChange,
  helpId
}: {
  label: string;
  values: string[];
  options: CatalogItem[];
  onChange: (value: string[]) => void;
  helpId?: string;
}) {
  return (
    <fieldset className="checks">
      <legend>
        {label} <HelpButton helpId={helpId} text={`Seleccione una o varias opciones para ${label.toLowerCase()}.`} />
      </legend>
      <MultiSelectDropdown
        label={`Seleccionar ${label.toLowerCase()}`}
        options={options.map((option) => ({ id: option.id, label: option.nombre }))}
        values={values}
        onChange={onChange}
      />
    </fieldset>
  );
}
