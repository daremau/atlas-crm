import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { ImportCsvError, parseContactCsv } from "./csv.js";

async function collect(input: string) {
  const rows = [];
  for await (const row of parseContactCsv(Readable.from([Buffer.from(input, "utf8")]))) {
    rows.push(row);
  }
  return rows;
}

async function errorOf(input: string): Promise<ImportCsvError> {
  try {
    await collect(input);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportCsvError);
    return error as ImportCsvError;
  }
  throw new Error("expected ImportCsvError");
}

describe("parseContactCsv", () => {
  it("maps the canonical header and values, with the file line per row", async () => {
    const rows = await collect(
      "first_name,last_name,email,phone,job_title,company_name\nAda,Lovelace,ada@example.com,+1 555 0100,Engineer,Analytical Engines\n",
    );
    expect(rows).toEqual([
      {
        row: 2,
        index: 1,
        values: {
          firstName: "Ada",
          lastName: "Lovelace",
          email: "ada@example.com",
          phone: "+1 555 0100",
          jobTitle: "Engineer",
          companyName: "Analytical Engines",
        },
      },
    ]);
  });

  it("accepts a plain async iterable, not just a Readable", async () => {
    async function* chunks(): AsyncGenerator<Buffer> {
      yield Buffer.from("first_name,email\n", "utf8");
      // Interleave with the event loop between chunks, like a real stream would.
      await new Promise((resolve) => setImmediate(resolve));
      yield Buffer.from("Ada,ada@example.com\n", "utf8");
    }
    const rows = [];
    for await (const row of parseContactCsv(chunks())) {
      rows.push(row);
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]?.values.email).toBe("ada@example.com");
  });

  it("accepts every documented alias, ignoring case, underscores, dashes and spacing", async () => {
    const rows = await collect(
      "First Name,LASTNAME,E-Mail,Telephone,Job Title,Organization\nAda,Lovelace,ada@example.com,555,Engineer,Analytical\n",
    );
    expect(rows[0]?.values).toMatchObject({
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      phone: "555",
      jobTitle: "Engineer",
      companyName: "Analytical",
    });

    const second = await collect(
      "given name,family name,email address,mobile,position,account\nB,G,b@x.com,1,Dev,Acme\n",
    );
    expect(second[0]?.values).toMatchObject({
      firstName: "B",
      lastName: "G",
      phone: "1",
      jobTitle: "Dev",
      companyName: "Acme",
    });
  });

  it("handles quoted fields, escaped quotes and embedded commas/newlines", async () => {
    const rows = await collect(
      'first_name,last_name,email,phone,job_title,company_name\n"Ada, Jr.","Lo""velace",a@x.com,,,\n"multi\nline",B,b@x.com,,,\n',
    );
    expect(rows[0]?.values.firstName).toBe("Ada, Jr.");
    expect(rows[0]?.values.lastName).toBe('Lo"velace');
    expect(rows[1]?.values.firstName).toBe("multi\nline");
  });

  it("handles a UTF-8 BOM and CRLF line endings", async () => {
    const rows = await collect("\uFEFFfirst_name,email\r\nAda,ada@example.com\r\n");
    expect(rows[0]?.values).toMatchObject({ firstName: "Ada", email: "ada@example.com" });
  });

  it("returns null for empty fields and ignores unknown columns", async () => {
    const rows = await collect("first_name,email,notes\nAda,,hello\n");
    expect(rows[0]?.values).toMatchObject({ firstName: "Ada", email: null });
    expect(rows[0]?.values).not.toHaveProperty("notes");
  });

  it("accepts a header-only file with no data rows", async () => {
    expect(await collect("first_name,email\n")).toEqual([]);
  });

  it("rejects an empty file", async () => {
    const error = await errorOf("");
    expect(error.message).toContain("empty");
  });

  it("rejects a header with no recognised column", async () => {
    const error = await errorOf("foo,bar\n1,2\n");
    expect(error.message).toContain("needs at least one of");
  });

  it("rejects a duplicated canonical column", async () => {
    const error = await errorOf("first_name,firstname\nAda,Ada\n");
    expect(error.message).toContain("appears twice");
  });

  it("rejects inconsistent column counts with the line number", async () => {
    const error = await errorOf("first_name,email\nAda,ada@example.com,extra\n");
    expect(error.message).toContain("Malformed CSV");
    expect(error.message).toContain("line");
  });

  it("rejects an unclosed quote with the line number", async () => {
    const error = await errorOf('first_name,email\n"Ada,ada@example.com\n');
    expect(error.message).toContain("Malformed CSV");
  });

  it("rejects a record over the 1 MiB bound instead of buffering it", async () => {
    const error = await errorOf(`first_name,email\n${"A".repeat(2 * 1048576)},a@x.com\n`);
    expect(error.message).toContain("Malformed CSV");
  });

  it("streams a very long field that still parses, for validation to judge", async () => {
    const long = "A".repeat(100000);
    const rows = await collect(`first_name,email\n${long},a@x.com\n`);
    expect(rows[0]?.values.firstName).toBe(long);
  });

  it("ignores hundreds of unknown columns and imports the known one", async () => {
    const header = ["email", ...Array.from({ length: 200 }, (_, i) => `extra_${String(i)}`)].join(
      ",",
    );
    const values = ["a@x.com", ...Array.from({ length: 200 }, () => "x")].join(",");
    const rows = await collect(`${header}\n${values}\n`);
    expect(rows[0]?.values).toMatchObject({ email: "a@x.com" });
  });
});
