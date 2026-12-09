import type { SiteBrandingTheme } from "./contracts";

export const normalizeEmailDomains = (domains: string | readonly string[]): string[] => {
  const values = typeof domains === "string" ? domains.split(",") : [...domains];
  return [...new Set(values.map((domain) => domain.trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
};

export const normalizeInstitutionalEmail = (email: string): string => email.trim().toLowerCase();

export const isEmailInAllowedDomains = (
  email: string | null | undefined,
  domains: string | readonly string[]
): boolean => {
  if (!email) return false;
  const normalizedEmail = normalizeInstitutionalEmail(email);
  const at = normalizedEmail.lastIndexOf("@");
  if (at < 1) return false;
  return normalizeEmailDomains(domains).includes(normalizedEmail.slice(at + 1));
};

export type SiteBrandingThemeParseResult =
  { success: true; data: SiteBrandingTheme } | { success: false; errors: string[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isHexColor = (value: unknown): value is string => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

const relativeLuminance = (color: string): number => {
  const linearChannel = (offset: number): number => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const red = linearChannel(1);
  const green = linearChannel(3);
  const blue = linearChannel(5);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrastRatio = (foreground: string, background: string): number => {
  const luminance = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return ((luminance[0] ?? 0) + 0.05) / ((luminance[1] ?? 0) + 0.05);
};

export const parseSiteBrandingTheme = (value: unknown): SiteBrandingThemeParseResult => {
  if (!isRecord(value)) {
    return { success: false, errors: ["La paleta de colores no tiene un formato válido."] };
  }

  const allowedFields = new Set(["primary", "pageBackground", "surface", "text", "muted", "border"]);
  const errors = Object.keys(value).some((key) => !allowedFields.has(key))
    ? ["La paleta contiene campos no permitidos."]
    : [];
  const primary = value.primary;
  const pageBackground = value.pageBackground;
  const surface = value.surface;
  const text = value.text;
  const muted = value.muted;
  const border = value.border;
  const colorFields = [
    ["color de marca", primary],
    ["fondo de página", pageBackground],
    ["superficie", surface],
    ["texto", text],
    ["texto secundario", muted],
    ["bordes", border]
  ] as const;
  for (const [label, color] of colorFields) {
    if (!isHexColor(color)) errors.push(`El ${label} debe ser un color hexadecimal de seis dígitos.`);
  }
  if (
    errors.length > 0 ||
    !isHexColor(primary) ||
    !isHexColor(pageBackground) ||
    !isHexColor(surface) ||
    !isHexColor(text) ||
    !isHexColor(muted) ||
    !isHexColor(border)
  ) {
    return { success: false, errors };
  }

  const theme: SiteBrandingTheme = {
    primary: primary.toLowerCase(),
    pageBackground: pageBackground.toLowerCase(),
    surface: surface.toLowerCase(),
    text: text.toLowerCase(),
    muted: muted.toLowerCase(),
    border: border.toLowerCase()
  };
  const contrastChecks: Array<[string, string, string]> = [
    [theme.primary, "#ffffff", "El color de marca debe contrastar al menos 4.5:1 con texto blanco."],
    [theme.primary, theme.pageBackground, "El color de marca debe contrastar al menos 4.5:1 con el fondo de página."],
    [theme.primary, theme.surface, "El color de marca debe contrastar al menos 4.5:1 con las superficies."],
    [theme.text, theme.pageBackground, "El texto debe contrastar al menos 4.5:1 con el fondo de página."],
    [theme.text, theme.surface, "El texto debe contrastar al menos 4.5:1 con las superficies."],
    [theme.muted, theme.pageBackground, "El texto secundario debe contrastar al menos 4.5:1 con el fondo de página."],
    [theme.muted, theme.surface, "El texto secundario debe contrastar al menos 4.5:1 con las superficies."]
  ];
  errors.push(
    ...contrastChecks
      .filter(([foreground, background]) => contrastRatio(foreground, background) < 4.5)
      .map(([, , message]) => message)
  );
  return errors.length > 0 ? { success: false, errors } : { success: true, data: theme };
};
