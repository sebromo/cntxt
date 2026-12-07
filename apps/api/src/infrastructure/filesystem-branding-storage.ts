import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSiteBrandingTheme, type SiteBrandingTheme } from "@cntxt/shared";
import type { BrandingImage, BrandingMimeType, BrandingStoragePort } from "@cntxt/backend/branding";

interface BrandingMetadata {
  fileName: string;
  mimeType: BrandingMimeType;
}

type BrandingAsset = "logo" | "banner";

const brandingDirectory = (): string => process.env.CNTXT_BRANDING_DIR ?? "/var/lib/cntxt/branding";
const metadataPath = (asset: BrandingAsset): string => join(brandingDirectory(), `${asset}.json`);
const themePath = (): string => join(brandingDirectory(), "theme.json");

const isMimeType = (value: unknown): value is BrandingMimeType =>
  value === "image/png" || value === "image/jpeg" || value === "image/webp";

const readMetadata = async (asset: BrandingAsset): Promise<BrandingMetadata | null> => {
  try {
    const raw = await readFile(metadataPath(asset), "utf8");
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== "object" ||
      value === null ||
      !("fileName" in value) ||
      !("mimeType" in value) ||
      typeof value.fileName !== "string" ||
      !new RegExp(`^${asset}-[a-f0-9-]+$`).test(value.fileName) ||
      !isMimeType(value.mimeType)
    ) {
      throw new Error(`The persisted CNTXT ${asset} metadata is invalid.`);
    }
    return { fileName: value.fileName, mimeType: value.mimeType };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
};

export class FilesystemBrandingStorage implements BrandingStoragePort {
  async logoExists(): Promise<boolean> {
    return (await readMetadata("logo")) !== null;
  }

  async readLogo(): Promise<BrandingImage | null> {
    return this.readImage("logo");
  }

  async readBanner(): Promise<BrandingImage | null> {
    return this.readImage("banner");
  }

  async replaceLogo(content: Uint8Array, mimeType: BrandingMimeType): Promise<void> {
    await this.replaceImage("logo", content, mimeType);
  }

  async replaceBanner(content: Uint8Array, mimeType: BrandingMimeType): Promise<void> {
    await this.replaceImage("banner", content, mimeType);
  }

  async removeLogo(): Promise<boolean> {
    return this.removeImage("logo");
  }

  async removeBanner(): Promise<boolean> {
    return this.removeImage("banner");
  }

  async readTheme(): Promise<SiteBrandingTheme | null> {
    try {
      const value: unknown = JSON.parse(await readFile(themePath(), "utf8"));
      const parsed = parseSiteBrandingTheme(value);
      if (!parsed.success) throw new Error("The persisted CNTXT branding theme is invalid.");
      return parsed.data;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
      throw error;
    }
  }

  async replaceTheme(theme: SiteBrandingTheme): Promise<void> {
    await mkdir(brandingDirectory(), { recursive: true, mode: 0o750 });
    const temporaryPath = join(brandingDirectory(), `theme-${randomUUID()}.tmp`);
    try {
      await writeFile(temporaryPath, JSON.stringify(theme), { mode: 0o640 });
      await rename(temporaryPath, themePath());
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }

  private async readImage(asset: BrandingAsset): Promise<BrandingImage | null> {
    const metadata = await readMetadata(asset);
    if (!metadata) return null;
    return {
      content: await readFile(join(brandingDirectory(), metadata.fileName)),
      mimeType: metadata.mimeType
    };
  }

  private async replaceImage(asset: BrandingAsset, content: Uint8Array, mimeType: BrandingMimeType): Promise<void> {
    const previous = await readMetadata(asset);
    await mkdir(brandingDirectory(), { recursive: true, mode: 0o750 });
    const fileName = `${asset}-${randomUUID()}`;
    const metadataTemp = join(brandingDirectory(), `${asset}-${randomUUID()}.tmp`);
    await writeFile(join(brandingDirectory(), fileName), content, { mode: 0o640 });
    try {
      await writeFile(metadataTemp, JSON.stringify({ fileName, mimeType }), { mode: 0o640 });
      await rename(metadataTemp, metadataPath(asset));
    } catch (error) {
      await Promise.all([rm(join(brandingDirectory(), fileName), { force: true }), rm(metadataTemp, { force: true })]);
      throw error;
    }
    if (previous) await rm(join(brandingDirectory(), previous.fileName), { force: true });
  }

  private async removeImage(asset: BrandingAsset): Promise<boolean> {
    const previous = await readMetadata(asset);
    if (!previous) return false;
    await Promise.all([
      rm(join(brandingDirectory(), previous.fileName), { force: true }),
      rm(metadataPath(asset), { force: true })
    ]);
    return true;
  }
}
