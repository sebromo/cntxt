import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrandingImage, BrandingStoragePort } from "@cntxt/backend/application/ports/branding-storage";
import type { BrandingMimeType } from "@cntxt/backend/domain/server-administration/branding-policy";

interface BrandingMetadata {
  fileName: string;
  mimeType: BrandingMimeType;
}

const brandingDirectory = (): string => process.env.CNTXT_BRANDING_DIR ?? "/var/lib/cntxt/branding";
const metadataPath = (): string => join(brandingDirectory(), "logo.json");

const isMimeType = (value: unknown): value is BrandingMimeType =>
  value === "image/png" || value === "image/jpeg" || value === "image/webp";

const readMetadata = async (): Promise<BrandingMetadata | null> => {
  try {
    const raw = await readFile(metadataPath(), "utf8");
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== "object" ||
      value === null ||
      !("fileName" in value) ||
      !("mimeType" in value) ||
      typeof value.fileName !== "string" ||
      !/^logo-[a-f0-9-]+$/.test(value.fileName) ||
      !isMimeType(value.mimeType)
    ) {
      throw new Error("The persisted CNTXT logo metadata is invalid.");
    }
    return { fileName: value.fileName, mimeType: value.mimeType };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
};

export class FilesystemBrandingStorage implements BrandingStoragePort {
  async logoExists(): Promise<boolean> {
    return (await readMetadata()) !== null;
  }

  async readLogo(): Promise<BrandingImage | null> {
    const metadata = await readMetadata();
    if (!metadata) return null;
    return {
      content: await readFile(join(brandingDirectory(), metadata.fileName)),
      mimeType: metadata.mimeType
    };
  }

  async replaceLogo(content: Uint8Array, mimeType: BrandingMimeType): Promise<void> {
    const previous = await readMetadata();
    await mkdir(brandingDirectory(), { recursive: true, mode: 0o750 });
    const fileName = `logo-${randomUUID()}`;
    const metadataTemp = join(brandingDirectory(), `logo-${randomUUID()}.tmp`);
    await writeFile(join(brandingDirectory(), fileName), content, { mode: 0o640 });
    try {
      await writeFile(metadataTemp, JSON.stringify({ fileName, mimeType }), { mode: 0o640 });
      await rename(metadataTemp, metadataPath());
    } catch (error) {
      await Promise.all([rm(join(brandingDirectory(), fileName), { force: true }), rm(metadataTemp, { force: true })]);
      throw error;
    }
    if (previous) await rm(join(brandingDirectory(), previous.fileName), { force: true });
  }

  async removeLogo(): Promise<boolean> {
    const previous = await readMetadata();
    if (!previous) return false;
    await Promise.all([
      rm(join(brandingDirectory(), previous.fileName), { force: true }),
      rm(metadataPath(), { force: true })
    ]);
    return true;
  }
}
