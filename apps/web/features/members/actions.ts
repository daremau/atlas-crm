"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { updateMemberRoleRequestSchema } from "@atlas/contracts";
import type { Role } from "@atlas/contracts";
import { ApiError } from "@/lib/api/errors";
import { changeMemberRoleRequest, removeMemberRequest } from "./api";
import { memberActionMessage } from "./messages";

export interface MemberActionResult {
  ok: boolean;
  error?: string;
}

const idSchema = z.uuid();

function failure(error: unknown, action: "change" | "remove"): MemberActionResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
  return { ok: false, error: memberActionMessage(error, action) };
}

/** Server Action: validates again (never trust the client), calls the API, then refreshes. */
export async function changeMemberRole(
  orgId: string,
  userId: string,
  role: Role,
): Promise<MemberActionResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, userId]);
  const body = updateMemberRoleRequestSchema.safeParse({ role });
  if (!ids.success || !body.success) {
    return { ok: false, error: body.error?.issues[0]?.message ?? "Choose a valid role." };
  }
  try {
    await changeMemberRoleRequest(ids.data[0], ids.data[1], body.data.role);
  } catch (error) {
    return failure(error, "change");
  }
  refresh();
  return { ok: true };
}

export async function removeMember(orgId: string, userId: string): Promise<MemberActionResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, userId]);
  if (!ids.success) return { ok: false, error: "That member could not be found." };
  try {
    await removeMemberRequest(ids.data[0], ids.data[1]);
  } catch (error) {
    return failure(error, "remove");
  }
  refresh();
  return { ok: true };
}
