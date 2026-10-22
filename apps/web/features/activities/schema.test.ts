import { describe, expect, it } from "vitest";
import { activityFormSchema, FUTURE_TIME_MESSAGE } from "./schema";

describe("activityFormSchema", () => {
  it("accepts a note with no time", () => {
    expect(activityFormSchema.safeParse({ type: "NOTE", body: " hi ", occurredAt: "" })).toEqual({
      success: true,
      data: { type: "NOTE", body: "hi", occurredAt: "" },
    });
  });

  it("requires text", () => {
    const result = activityFormSchema.safeParse({ type: "CALL", body: "  ", occurredAt: "" });
    expect(result.success).toBe(false);
  });

  it("refuses text over 10000 characters", () => {
    expect(
      activityFormSchema.safeParse({ type: "NOTE", body: "x".repeat(10001), occurredAt: "" })
        .success,
    ).toBe(false);
  });

  it("refuses a time in the future with the form's wording", () => {
    const future = new Date(Date.now() + 86_400_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = `${String(future.getFullYear())}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
    const result = activityFormSchema.safeParse({ type: "NOTE", body: "x", occurredAt: local });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(FUTURE_TIME_MESSAGE);
  });

  it("accepts a time in the past", () => {
    expect(
      activityFormSchema.safeParse({ type: "NOTE", body: "x", occurredAt: "2020-01-01T10:00" })
        .success,
    ).toBe(true);
  });
});
