import type { BrandingMimeType } from "../../domain/server-administration/branding-policy";

export interface BrandingImage {
  content: Uint8Array;
  mimeType: BrandingMimeType;
}

export interface BrandingStoragePort {
  logoExists(): Promise<boolean>;
  readLogo(): Promise<BrandingImage | null>;
  replaceLogo(content: Uint8Array, mimeType: BrandingMimeType): Promise<void>;
  removeLogo(): Promise<boolean>;
}

export interface BrandingAuditPort {
  recordBrandingChange(
    actorUserId: string,
    action: "site_logo_updated" | "site_logo_removed",
    metadata: { mimeType: BrandingMimeType } | null
  ): Promise<void>;
}
