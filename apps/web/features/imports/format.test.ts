import { describe, expect, it } from "vitest";
import { IMPORT_MAX_FILE_BYTES } from "@atlas/contracts";
import type { ImportJob } from "@atlas/contracts";
import {
  IMPORT_STATUS_LABELS,
  IMPORT_STATUS_VARIANTS,
  importCountsSummary,
  importFileError,
  isImportRunning,
} from "./format";

function job(overrides: Partial<ImportJob> = {}): ImportJob {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    organizationId: "22222222-2222-4222-8222-222222222222",
    createdBy: "33333333-3333-4333-8333-333333333333",
    filename: "contacts.csv",
    status: "PENDING",
    totalRows: null,
    processedRows: 0,
    successfulRows: 0,
    failedRows: 0,
    rejectPath: null,
    error: null,
    createdAt: "2026-11-09T10:00:00.000Z",
    startedAt: null,
    completedAt: null,
    ...overrides,
  };
}

function file(name: string, type = "text/csv", size = 40): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("import status helpers", () => {
  it("labels every status and treats queued/running as running", () => {
    expect(IMPORT_STATUS_LABELS).toEqual({
      PENDING: "Queued",
      PROCESSING: "Running",
      COMPLETED: "Completed",
      FAILED: "Failed",
    });
    expect(IMPORT_STATUS_VARIANTS.FAILED).toBe("destructive");
    expect(isImportRunning("PENDING")).toBe(true);
    expect(isImportRunning("PROCESSING")).toBe(true);
    expect(isImportRunning("COMPLETED")).toBe(false);
    expect(isImportRunning("FAILED")).toBe(false);
  });

  it("summarises the three counters", () => {
    expect(importCountsSummary(job({ processedRows: 12, successfulRows: 10, failedRows: 2 }))).toBe(
      "12 processed · 10 imported · 2 rejected",
    );
  });
});

describe("importFileError (client pre-check)", () => {
  it("accepts a reasonable CSV", () => {
    expect(importFileError(file("contacts.csv"))).toBeNull();
    expect(importFileError(file("CONTACTS.CSV", "text/csv; charset=utf-8"))).toBeNull();
    expect(importFileError(file("contacts.csv", ""))).toBeNull();
  });

  it("requires a file and a .csv extension", () => {
    expect(importFileError(null)).toBe("Choose a CSV file to upload.");
    expect(importFileError(file("contacts.txt"))).toBe("Upload a .csv file.");
  });

  it("rejects an empty file and anything over 10 MB", () => {
    expect(importFileError(file("empty.csv", "text/csv", 0))).toBe("The file is empty.");
    expect(importFileError(file("huge.csv", "text/csv", IMPORT_MAX_FILE_BYTES + 1))).toBe(
      "Imports are limited to 10 MB.",
    );
  });

  it("rejects a non-CSV MIME type when the browser sends one", () => {
    expect(importFileError(file("contacts.csv", "image/png"))).toBe(
      "Upload a CSV file (text/csv).",
    );
  });
});
