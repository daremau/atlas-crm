import { describe, expect, it } from "vitest";
import { mailtoHref, telHref } from "./contact-row";

describe("telHref", () => {
  it("links digits, a leading plus, spaces and dashes", () => {
    expect(telHref("+1 555-123 4567")).toBe("tel:+15551234567");
    expect(telHref("020 7946 0958")).toBe("tel:02079460958");
  });

  // Regression (QA M-1 on PR #134): common written forms with parentheses or dots were not linked.
  it("links numbers written with parentheses and dots, keeping only + and digits", () => {
    expect(telHref("+1 (555) 010-1234")).toBe("tel:+15550101234");
    expect(telHref("(020) 7946.0958")).toBe("tel:02079460958");
    expect(telHref("555.010.1234")).toBe("tel:5550101234");
  });

  it("requires 7 to 15 digits", () => {
    expect(telHref("123-456")).toBeNull();
    expect(telHref("1234567")).toBe("tel:1234567");
    expect(telHref("+1234567890123456")).toBeNull();
  });

  it("keeps anything else as plain text", () => {
    for (const phone of [
      "javascript:alert(1)",
      "555-1234 ext. 9",
      "(555) 123",
      "1+2",
      "+1 555 0101 x2",
      "tel:+15550101234",
      "+",
      "",
      "call me",
    ]) {
      expect(telHref(phone)).toBeNull();
    }
    expect(telHref(null)).toBeNull();
  });
});

describe("mailtoHref", () => {
  it("builds a plain mailto link", () => {
    expect(mailtoHref("rae@example.com")).toBe("mailto:rae@example.com");
    expect(mailtoHref(null)).toBeNull();
  });

  it("cannot add headers through the address", () => {
    const href = mailtoHref("a@b.co?cc=evil@x.com&subject=hi") ?? "";
    expect(href.startsWith("mailto:a@b.co%3Fcc")).toBe(true);
    expect(href).not.toContain("?");
    expect(href).not.toContain("&");
  });
});
