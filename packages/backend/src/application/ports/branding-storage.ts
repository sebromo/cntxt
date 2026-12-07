import type { BrandingMimeType } from "../../domain/server-administration/branding-policy";
import type { SiteBrandingTheme } from "@cntxt/shared";

export interface BrandingImage {
  content: Uint8Array;
  mimeType: BrandingMimeType;
}

export type BrandingAuditAction =
  | "site_logo_updated"
  | "site_logo_removed"
  | "site_banner_updated"
  | "site_banner_removed"
  | "site_branding_theme_updated";

export type BrandingAuditMetadata = { mimeType: BrandingMimeType } | { theme: SiteBrandingTheme } | null;

export interface BrandingStoragePort {
  logoExists(): Promise<boolean>;
  readLogo(): Promise<BrandingImage | null>;
  replaceLogo(content: Uint8Array, mimeType: BrandingMimeType): Promise<void>;
  removeLogo(): Promise<boolean>;
  readBanner(): Promise<BrandingImage | null>;
  replaceBanner(content: Uint8Array, mimeType: BrandingMimeType): Promise<void>;
  removeBanner(): Promise<boolean>;
  readTheme(): Promise<SiteBrandingTheme | null>;
  replaceTheme(theme: SiteBrandingTheme): Promise<void>;
}

export interface BrandingAuditPort {
  recordBrandingChange(
    actorUserId: string,
    action: BrandingAuditAction,
    metadata: BrandingAuditMetadata
  ): Promise<void>;
}
