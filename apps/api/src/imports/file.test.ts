import { describe, expect, it } from "vitest";
import { IMPORT_MAX_FILE_BYTES } from "@atlas/contracts";
import { DomainError } from "../common/errors/domain-error.js";
import { sanitizeImportFilename, validateImportFile } from "./file.js";
import type { UploadedFileLike } from "./file.js";

function upload(overrides: Partial<UploadedFileLike> = {}): UploadedFileLike {
  const bytes = Buffer.from("first_name,email\nAda,ada@example.com\n", "utf8");
  return {
    originalname: "contacts.csv",
    mimetype: "text/csv",
    size: bytes.length,
    buffer: bytes,
    ...overrides,
  };
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`expected DomainError ${code}`);
}

describe("sanitizeImportFilename", () => {
  it("keeps only the last path segment", () => {
    expect(sanitizeImportFilename("../../etc/contacts.csv")).toBe("contacts.csv");
    expect(sanitizeImportFilename("C:\\Users\\ada\\Q3 contacts.csv")).toBe("Q3 contacts.csv");
  });

  it("strips control characters and collapses whitespace", () => {
    expect(sanitizeImportFilename("Q3\u0000\u001f   contacts.csv")).toBe("Q3 contacts.csv");
    expect(sanitizeImportFilename("  padded.csv  ")).toBe("padded.csv");
  });

  it("always keeps the .csv extension within 200 characters", () => {
    const long = `${"a".repeat(400)}.csv`;
    const sanitized = sanitizeImportFilename(long);
    expect(sanitized.length).toBe(200);
    expect(sanitized.endsWith(".csv")).toBe(true);
  });

  it("returns a non-CSV name unchanged (so validation can reject it)", () => {
    expect(sanitizeImportFilename("notes.txt")).toBe("notes.txt");
    expect(sanitizeImportFilename("../../")).toBe("");
  });

  it("gives a bare extension a usable stem", () => {
    expect(sanitizeImportFilename(".csv")).toBe("contacts.csv");
  });
});

describe("validateImportFile", () => {
  it("accepts a plain UTF-8 CSV", () => {
    const result = validateImportFile(upload());
    expect(result.filename).toBe("contacts.csv");
    expect(result.bytes.toString("utf8")).toContain("Ada");
  });

  it("accepts an uppercase extension and a MIME type with parameters", () => {
    const result = validateImportFile(
      upload({ originalname: "CONTACTS.CSV", mimetype: "text/csv; charset=utf-8" }),
    );
    expect(result.filename).toBe("CONTACTS.csv");
  });

  it("requires a file", () => {
    expectCode(() => validateImportFile(undefined), "IMPORT_FILE_INVALID");
  });

  it("rejects a non-CSV extension even with a CSV MIME type", () => {
    expectCode(
      () => validateImportFile(upload({ originalname: "contacts.txt" })),
      "IMPORT_FILE_INVALID",
    );
  });

  it("rejects a non-CSV MIME type even with a .csv name", () => {
    expectCode(
      () => validateImportFile(upload({ mimetype: "application/x-msdownload" })),
      "IMPORT_FILE_INVALID",
    );
  });

  it("rejects an empty file", () => {
    expectCode(
      () => validateImportFile(upload({ size: 0, buffer: Buffer.alloc(0) })),
      "IMPORT_FILE_INVALID",
    );
  });

  it("rejects binary content (NUL bytes) even when it claims text/csv", () => {
    expectCode(
      () => validateImportFile(upload({ buffer: Buffer.from([0x4d, 0x5a, 0x00, 0x01]) })),
      "IMPORT_FILE_INVALID",
    );
  });

  it("rejects non-UTF8 bytes instead of storing mojibake", () => {
    // latin-1 `caf\xe9`: 0xe9 alone is not valid UTF-8.
    const buffer = Buffer.concat([
      Buffer.from("first_name,email\nAda,", "utf8"),
      Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
    ]);
    try {
      validateImportFile(upload({ buffer, size: buffer.length }));
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("IMPORT_FILE_INVALID");
      expect((error as DomainError).detail).toContain("UTF-8");
      return;
    }
    throw new Error("expected DomainError IMPORT_FILE_INVALID");
  });

  it("accepts multibyte UTF-8 text", () => {
    const buffer = Buffer.from("first_name,email\nZoë,zoe@example.com\n", "utf8");
    expect(validateImportFile(upload({ buffer, size: buffer.length })).filename).toBe(
      "contacts.csv",
    );
  });

  it("rejects anything over the 10 MiB bucket limit", () => {
    expectCode(
      () =>
        validateImportFile(upload({ size: IMPORT_MAX_FILE_BYTES + 1, buffer: Buffer.alloc(1) })),
      "PAYLOAD_TOO_LARGE",
    );
    expectCode(
      () => validateImportFile(upload({ buffer: Buffer.alloc(IMPORT_MAX_FILE_BYTES + 1) })),
      "PAYLOAD_TOO_LARGE",
    );
  });

  it("sanitizes a traversal name before it is stored", () => {
    const result = validateImportFile(upload({ originalname: "../../contacts.csv" }));
    expect(result.filename).toBe("contacts.csv");
  });
});
