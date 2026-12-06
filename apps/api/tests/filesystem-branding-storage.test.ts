import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FilesystemBrandingStorage } from "../src/infrastructure/filesystem-branding-storage";

let directory: string | undefined;
let previousDirectory: string | undefined;

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
  if (previousDirectory === undefined) delete process.env.CNTXT_BRANDING_DIR;
  else process.env.CNTXT_BRANDING_DIR = previousDirectory;
  previousDirectory = undefined;
});

describe("FilesystemBrandingStorage", () => {
  it("atomically replaces, reads, and removes images under the configured storage directory", async () => {
    previousDirectory = process.env.CNTXT_BRANDING_DIR;
    directory = await mkdtemp(join(tmpdir(), "cntxt-branding-test-"));
    process.env.CNTXT_BRANDING_DIR = directory;
    const storage = new FilesystemBrandingStorage();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x01]);

    expect(await storage.logoExists()).toBe(false);
    await storage.replaceLogo(png, "image/png");
    expect(await storage.readLogo()).toEqual({ content: png, mimeType: "image/png" });
    await storage.replaceLogo(jpeg, "image/jpeg");
    expect(await storage.readLogo()).toEqual({ content: jpeg, mimeType: "image/jpeg" });
    const names = await readdir(directory);
    expect(names).toHaveLength(2);
    expect(names).toContain("logo.json");
    await expect(storage.removeLogo()).resolves.toBe(true);
    expect(await storage.logoExists()).toBe(false);
    expect(await readdir(directory)).toEqual([]);
  });

  it("rejects malformed persisted metadata without exposing arbitrary file paths", async () => {
    previousDirectory = process.env.CNTXT_BRANDING_DIR;
    directory = await mkdtemp(join(tmpdir(), "cntxt-branding-test-"));
    process.env.CNTXT_BRANDING_DIR = directory;
    await writeFile(join(directory, "logo.json"), JSON.stringify({ fileName: "../../secret", mimeType: "image/png" }));

    await expect(new FilesystemBrandingStorage().readLogo()).rejects.toThrow("metadata is invalid");
  });
});
