export interface ServerSettings {
  general: {
    supportContact: string;
    supportEmail: string;
    institutionalContact: string;
  };
  sessions: {
    lifetimeMinutes: number;
    refreshMinutes: number;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
  settingsVersion: number;
  updatedAt: string;
}

export class ServerSettingsPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServerSettingsPolicyError";
  }
}

const objectValue = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ServerSettingsPolicyError("La configuración debe ser un objeto.");
  }
  return value as Record<string, unknown>;
};

const requiredText = (value: unknown, label: string, maximum: number): string => {
  if (typeof value !== "string" || value.trim().length > maximum) {
    throw new ServerSettingsPolicyError(`${label} debe ser texto de hasta ${maximum} caracteres.`);
  }
  return value.trim();
};

export const validateGeneralSettings = (input: unknown): ServerSettings["general"] => {
  const value = objectValue(input);
  const supportContact = requiredText(value.supportContact, "El contacto de soporte", 160);
  const supportEmail = requiredText(value.supportEmail, "El correo de soporte", 254).toLowerCase();
  const institutionalContact = requiredText(value.institutionalContact, "El contacto institucional", 500);
  if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
    throw new ServerSettingsPolicyError("El correo de soporte no tiene un formato válido.");
  }
  return { supportContact, supportEmail, institutionalContact };
};

export const validateSessionSettings = (input: unknown): ServerSettings["sessions"] => {
  const value = objectValue(input);
  const lifetimeMinutes = value.lifetimeMinutes;
  const refreshMinutes = value.refreshMinutes;
  if (
    typeof lifetimeMinutes !== "number" ||
    !Number.isInteger(lifetimeMinutes) ||
    lifetimeMinutes < 5 ||
    lifetimeMinutes > 43200
  ) {
    throw new ServerSettingsPolicyError("La duración de sesión debe estar entre 5 minutos y 30 días.");
  }
  if (
    typeof refreshMinutes !== "number" ||
    !Number.isInteger(refreshMinutes) ||
    refreshMinutes < 1 ||
    refreshMinutes > 43200 ||
    refreshMinutes > lifetimeMinutes
  ) {
    throw new ServerSettingsPolicyError("La actualización debe ser positiva y no superar la duración de sesión.");
  }
  return { lifetimeMinutes, refreshMinutes };
};

export const validateMaintenanceSettings = (input: unknown): ServerSettings["maintenance"] => {
  const value = objectValue(input);
  if (typeof value.enabled !== "boolean") {
    throw new ServerSettingsPolicyError("Indica si el modo de mantenimiento está activo.");
  }
  return {
    enabled: value.enabled,
    message: requiredText(value.message, "El mensaje de mantenimiento", 500)
  };
};
