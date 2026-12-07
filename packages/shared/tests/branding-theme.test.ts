import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_BRANDING_THEME } from "../src/contracts";
import { parseSiteBrandingTheme } from "../src/validation";

describe("site branding theme validation", () => {
  it("accepts the default palette and normalizes hexadecimal case", () => {
    expect(parseSiteBrandingTheme(DEFAULT_SITE_BRANDING_THEME)).toEqual({
      success: true,
      data: DEFAULT_SITE_BRANDING_THEME
    });
    expect(
      parseSiteBrandingTheme({
        ...DEFAULT_SITE_BRANDING_THEME,
        primary: DEFAULT_SITE_BRANDING_THEME.primary.toUpperCase()
      })
    ).toMatchObject({ success: true, data: { primary: "#664ba1" } });
  });

  it("rejects invalid colors, unapproved fields, and insufficient text contrast", () => {
    expect(parseSiteBrandingTheme({ ...DEFAULT_SITE_BRANDING_THEME, primary: "rebeccapurple" })).toMatchObject({
      success: false
    });
    expect(parseSiteBrandingTheme({ ...DEFAULT_SITE_BRANDING_THEME, extra: "#000000" })).toMatchObject({
      success: false
    });
    expect(parseSiteBrandingTheme({ ...DEFAULT_SITE_BRANDING_THEME, muted: "#ffffff" })).toMatchObject({
      success: false,
      errors: expect.arrayContaining([expect.stringContaining("texto secundario")])
    });
  });
});
