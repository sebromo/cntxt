import { ApplicationError } from "../errors";
import type { OAuthSettingsRepository } from "../ports/oauth-settings-repository";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import {
  OAuthSettingsPolicyError,
  validateOAuthSettingsUpdate
} from "../../domain/server-administration/oauth-settings-policy";

export class OAuthSettingsService {
  constructor(
    private readonly repository: OAuthSettingsRepository,
    private readonly authorization: SiteAuthorizationPort
  ) {}

  initialize() {
    return this.repository.initialize();
  }

  read(actorUserId: string) {
    return this.withAdministrator(actorUserId, () => this.repository.read());
  }

  update(actorUserId: string, input: unknown) {
    return this.withAdministrator(actorUserId, async () => {
      try {
        return await this.repository.update(validateOAuthSettingsUpdate(input), actorUserId);
      } catch (error) {
        if (error instanceof OAuthSettingsPolicyError) {
          throw new ApplicationError("INVALID_AUTH_SETTINGS", error.message, undefined, "validation");
        }
        throw error;
      }
    });
  }

  private async withAdministrator<T>(actorUserId: string, operation: () => Promise<T>): Promise<T> {
    if (!(await this.authorization.isAdministrator(actorUserId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    }
    return operation();
  }
}
