import type { OAuthSettingsUpdate, OAuthSettingsView } from "../../domain/server-administration/oauth-settings-policy";

export interface OAuthSettingsRepository {
  initialize(): Promise<void>;
  read(): Promise<OAuthSettingsView>;
  update(input: OAuthSettingsUpdate, actorUserId: string): Promise<OAuthSettingsView>;
}
