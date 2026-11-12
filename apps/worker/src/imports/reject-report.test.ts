import type { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { ImportColumn } from "./csv.js";
import { createRejectReportWriter, rejectReportLine, sanitizeRejectCell } from "./reject-report.js";
import type { RejectedRow } from "./reject-report.js";

function values(overrides: Partial<Record<ImportColumn, string | null>> = {}) {
  return {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    phone: null,
    jobTitle: null,
    companyName: null,
    ...overrides,
  };
}

function row(overrides: Partial<RejectedRow> = {}): RejectedRow {
  return { row: 2, reason: "Enter an email address", values: values(), ...overrides };
}

describe("sanitizeRejectCell", () => {
  it("escapes every spreadsheet formula lead-in", () => {
    for (const value of ["=SUM(A1)", "+1", "-2", "@cmd", "\tx", "\rx"]) {
      expect(sanitizeRejectCell(value)).toContain(`'${value}`);
    }
    expect(sanitizeRejectCell("plain")).toBe("plain");
    expect(sanitizeRejectCell(null)).toBe("");
  });

  it("quotes commas, quotes, CR and LF after escaping", () => {
    expect(sanitizeRejectCell("Lovelace, Ada")).toBe('"Lovelace, Ada"');
    expect(sanitizeRejectCell('say "hi"')).toBe('"say ""hi"""');
    expect(sanitizeRejectCell("line\nbreak")).toBe('"line\nbreak"');
    expect(sanitizeRejectCell('=HYPERLINK("x,y")')).toBe('"\'=HYPERLINK(""x,y"")"');
  });
});

describe("rejectReportLine", () => {
  it("writes the file line, reason and all eight columns", () => {
    expect(rejectReportLine(row({ row: 7, reason: "duplicate email" }))).toBe(
      "7,duplicate email,Ada,Lovelace,ada@example.com,,,",
    );
  });
});

describe("createRejectReportWriter", () => {
  function capture() {
    let text = "";
    let uploads = 0;
    const upload = vi.fn((body: Readable) => {
      uploads += 1;
      return new Promise<void>((resolve, reject) => {
        body.on("data", (chunk: Buffer) => {
          text += chunk.toString("utf8");
        });
        body.on("end", resolve);
        body.on("error", reject);
      });
    });
    return {
      upload,
      text: () => text,
      uploads: () => uploads,
    };
  }

  it("creates no object when nothing is rejected", async () => {
    const sink = capture();
    const writer = createRejectReportWriter({ upload: sink.upload });
    expect(await writer.finish()).toBe(false);
    expect(sink.upload).not.toHaveBeenCalled();
  });

  it("streams the header once and the rows as they are added", async () => {
    const sink = capture();
    const writer = createRejectReportWriter({ upload: sink.upload });
    writer.add(row({ row: 2 }));
    writer.add(row({ row: 5, reason: "duplicate email", values: values({ firstName: "=cmd" }) }));
    expect(await writer.finish()).toBe(true);
    expect(sink.upload).toHaveBeenCalledOnce();
    const lines = sink
      .text()
      .split("\n")
      .filter((line) => line !== "");
    expect(lines).toEqual([
      "row,reason,first_name,last_name,email,phone,job_title,company_name",
      "2,Enter an email address,Ada,Lovelace,ada@example.com,,,",
      "5,duplicate email,'=cmd,Lovelace,ada@example.com,,,",
    ]);
  });

  it("aborts a stream without waiting for a reader", async () => {
    const upload = vi.fn((body: Readable) => {
      return new Promise<void>((resolve, reject) => {
        body.on("end", resolve);
        body.on("error", reject);
        body.resume();
      });
    });
    const writer = createRejectReportWriter({ upload });
    writer.add(row());
    await writer.abort();
    await expect(writer.finish()).resolves.toBe(false);
  });

  it("ignores adds after abort", async () => {
    const upload = vi.fn(() => Promise.resolve());
    const writer = createRejectReportWriter({ upload });
    await writer.abort();
    writer.add(row());
    await expect(writer.finish()).resolves.toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it("does not hang the abort when the upload already rejected", async () => {
    const upload = vi.fn(() => Promise.reject(new Error("wedged")));
    const writer = createRejectReportWriter({ upload });
    writer.add(row());
    await writer.abort();
    await expect(writer.finish()).resolves.toBe(false);
  });
});
