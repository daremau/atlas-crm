import { describe, expect, it } from "vitest";
import { sanitizeImportFilename, validateImportFile } from "./file.js";

const bytes = (text: string) => Buffer.from(text, "utf8");

function upload(overrides: Record<string, unknown> = {}) {
  return {
    originalname: "contacts.csv",
    mimetype: "text/csv",
    size: 20,
    buffer: bytes("first_name,email\n"),
    ...overrides,
  } as unknown as Parameters<typeof validateImportFile>[0];
}

describe("sanitizeImportFilename", () => {
  it("keeps the last path segment and collapses whitespace", () => {
    expect(sanitizeImportFilename("C:\\fakepath\\my  contacts.csv")).toBe("my contacts.csv");
    expect(sanitizeImportFilename("/tmp/a.CSV")).toBe("a.csv");
  });

  it("strips control characters and DEL", () => {
    expect(sanitizeImportFilename(`a${String.fromCharCode(7)}b.csv`)).toBe("ab.csv");
    expect(sanitizeImportFilename(`a${String.fromCharCode(127)}b.csv`)).toBe("ab.csv");
  });

  it("defaults an empty stem to contacts.csv", () => {
    expect(sanitizeImportFilename(".csv")).toBe("contacts.csv");
  });

  it("returns a non-csv name unchanged so validation can reject it", () => {
    expect(sanitizeImportFilename("notes.txt")).toBe("notes.txt");
  });
});

describe("validateImportFile", () => {
  it("accepts a CSV with parameters on the MIME type", () => {
    const validated = validateImportFile(upload({ mimetype: "text/csv; charset=utf-8" }));
    expect(validated.filename).toBe("contacts.csv");
  });

  it.each([
    ["missing file", undefined, "Choose a CSV file to upload."],
    ["wrong extension", { originalname: "contacts.txt" }, "Upload a .csv file."],
    ["wrong type", { mimetype: "application/json" }, "Upload a CSV file (text/csv)."],
    ["empty file", { size: 0, buffer: Buffer.alloc(0) }, "The file is empty."],
    ["oversized file", { size: 10485761, buffer: bytes("x") }, "Imports are limited to 10 MB."],
    ["non UTF-8 bytes", { buffer: Buffer.from([0x63, 0xe9, 0x76]) }, "must be UTF-8 encoded"],
    ["NUL byte", { buffer: Buffer.from([0x61, 0x00]) }, "does not look like text"],
  ])("rejects %s", (_label, override, message) => {
    const file = override === undefined ? undefined : upload(override);
    expect(() => validateImportFile(file)).toThrow(message);
  });
});
