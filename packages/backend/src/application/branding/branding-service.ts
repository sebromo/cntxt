import { ApplicationError } from "../errors";
import type { BrandingAuditPort, BrandingStoragePort } from "../ports/branding-storage";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import { BrandingPolicyError, validateBrandingImage } from "../../domain/server-administration/branding-policy";

export class BrandingService {
  constructor(
    private readonly storage: BrandingStoragePort,
    private readonly authorization: SiteAuthorizationPort,
    private readonly audit: BrandingAuditPort
  ) {}

  async logoUrl() {
    return { logoUrl: (await this.storage.logoExists()) ? "/api/site/branding/logo" : null };
  }

  readLogo() {
    return this.storage.readLogo();
  }

  async updateLogo(actorUserId: string, content: Uint8Array) {
    await this.requireAdministrator(actorUserId);
    let mimeType: ReturnType<typeof validateBrandingImage>;
    try {
      mimeType = validateBrandingImage(content);
    } catch (error) {
      if (error instanceof BrandingPolicyError) {
        throw new ApplicationError("INVALID_LOGO", error.message, undefined, "validation");
      }
      throw error;
    }
    await this.storage.replaceLogo(content, mimeType);
    await this.audit.recordBrandingChange(actorUserId, "site_logo_updated", { mimeType });
    return { logoUrl: "/api/site/branding/logo" };
  }

  async removeLogo(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    if (await this.storage.removeLogo()) {
      await this.audit.recordBrandingChange(actorUserId, "site_logo_removed", null);
    }
    return { logoUrl: null };
  }

  assertAdministrator(actorUserId: string) {
    return this.requireAdministrator(actorUserId);
  }

  private async requireAdministrator(actorUserId: string): Promise<void> {
    if (!(await this.authorization.isAdministrator(actorUserId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización administrativa.");
    }
  }
}
