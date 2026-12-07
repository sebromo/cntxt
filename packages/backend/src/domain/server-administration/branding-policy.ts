export type BrandingMimeType = "image/png" | "image/jpeg" | "image/webp";

export class BrandingPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrandingPolicyError";
  }
}

export const brandingMimeType = (file: Uint8Array): BrandingMimeType | null => {
  if (
    file.length >= 8 &&
    file[0] === 0x89 &&
    file[1] === 0x50 &&
    file[2] === 0x4e &&
    file[3] === 0x47 &&
    file[4] === 0x0d &&
    file[5] === 0x0a &&
    file[6] === 0x1a &&
    file[7] === 0x0a
  ) {
    return "image/png";
  }
  if (file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff) return "image/jpeg";
  if (
    file.length >= 12 &&
    String.fromCharCode(...file.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...file.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
};

export const validateBrandingImage = (file: Uint8Array, label: "logo" | "banner" = "logo"): BrandingMimeType => {
  if (file.length === 0) throw new BrandingPolicyError(`El ${label} no puede estar vacío.`);
  const mimeType = brandingMimeType(file);
  if (!mimeType) throw new BrandingPolicyError(`El ${label} debe ser una imagen PNG, JPEG o WebP válida.`);
  return mimeType;
};
