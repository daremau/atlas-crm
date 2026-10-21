"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  archiveDealRequestSchema,
  createDealRequestSchema,
  updateDealRequestSchema,
} from "@atlas/contracts";
import type { Deal } from "@atlas/contracts";
import { zodFieldErrors } from "@/features/shared/messages";
import { ApiError } from "@/lib/api/errors";
import { createDealRequest, getDeal, setDealArchivedRequest, updateDealRequest } from "./api";
import { dealFailure } from "./messages";
import type { DealActionState } from "./messages";
import { isFormField } from "./schema";

export type DealResult = DealActionState & { deal?: Deal };

const idSchema = z.uuid();
const ID_ERROR: DealResult = { ok: false, formError: "That deal could not be found." };

function fromZod(error: z.ZodError): DealResult {
  const fieldErrors = zodFieldErrors(error, isFormField);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: false, formError: error.issues[0]?.message ?? "Check the details and try again." };
}

function failure(error: unknown, action: Parameters<typeof dealFailure>[1]): DealResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
  const result = dealFailure(error, action);
  // The record moved on: refresh so the page behind the message shows what is current.
  if (result.conflict === true) refresh();
  return result;
}

/** Server Action: validates again (never trust the client), calls the API, then redirects. */
export async function createDeal(orgId: string, input: unknown): Promise<DealResult> {
  const id = idSchema.safeParse(orgId);
  const body = createDealRequestSchema.safeParse(input);
  if (!id.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let created: Deal;
  try {
    created = await createDealRequest(id.data, body.data);
  } catch (error) {
    return failure(error, "save");
  }
  redirect(`/app/deals/${created.id}?notice=created`);
}

/** `input` carries `expectedVersion` and only the changed fields. */
export async function updateDeal(
  orgId: string,
  dealId: string,
  input: unknown,
): Promise<DealResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, dealId]);
  const body = updateDealRequestSchema.safeParse(input);
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let deal: Deal;
  try {
    deal = await updateDealRequest(ids.data[0], ids.data[1], body.data);
  } catch (error) {
    return failure(error, "save");
  }
  refresh();
  return { ok: true, deal };
}

export async function setDealArchived(
  orgId: string,
  dealId: string,
  archived: boolean,
  expectedVersion: number,
): Promise<DealResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, dealId]);
  const body = archiveDealRequestSchema.safeParse({ expectedVersion });
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let deal: Deal;
  try {
    deal = await setDealArchivedRequest(ids.data[0], ids.data[1], archived, body.data);
  } catch (error) {
    return failure(error, archived ? "archive" : "unarchive");
  }
  refresh();
  return { ok: true, deal };
}

/** Re-fetches the deal for "Load latest version" after a conflict. */
export async function loadLatestDeal(orgId: string, dealId: string): Promise<DealResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, dealId]);
  if (!ids.success) return ID_ERROR;
  try {
    const deal = await getDeal(ids.data[0], ids.data[1]);
    refresh();
    return { ok: true, deal };
  } catch (error) {
    return failure(error, "load");
  }
}
