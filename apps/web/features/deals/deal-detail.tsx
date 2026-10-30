"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { ReactNode } from "react";
import type { Deal, Member, PipelineStage } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DetailField as Field, DetailTime as When } from "@/components/detail-parts";
import { EntityActions } from "@/components/entity-actions";
import { Badge } from "@/components/ui/badge";
import { moveDeal, setDealArchived } from "./actions";
import { DealForm } from "./deal-form";
import { formatCloseDate } from "./deal-row";
import { MoveMenu } from "./move-menu";
import { formatMoney } from "./money";
import { StageBadge } from "./stage-badge";

interface DealDetailProps {
  orgId: string;
  deal: Deal;
  ownerName: string;
  members: Member[];
  currentUserId: string;
  /** The caller may edit and archive this deal (manager, or a rep who owns it). */
  canEdit: boolean;
  /** The caller may assign the deal to anyone (`deals.write.all`). */
  canChooseOwner: boolean;
  /** Set by the redirect after creating, e.g. "Deal created". */
  initialNotice: string;
  /** The deal's pipeline stages in order. Empty hides the move menu (not loaded). */
  stages: readonly PipelineStage[];
  /** Server-rendered section below the details (the deal's tasks). */
  tasksSection?: ReactNode;
  /** The activity timeline (server-rendered, behind Suspense), below the tasks. */
  timelineSection?: ReactNode;
}

/** Shown when a stage move from this page loses a race (409): the page has been refreshed. */
export const MOVE_CONFLICT_MESSAGE =
  "This deal changed since you opened it. The page now shows the latest version.";

const LINK = "underline underline-offset-4";

/** The deal header and fields, with inline edit and archive/unarchive. */
export function DealDetail({
  orgId,
  deal,
  ownerName,
  members,
  currentUserId,
  canEdit,
  canChooseOwner,
  initialNotice,
  stages,
  tasksSection,
  timelineSection,
}: DealDetailProps) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [moving, startMove] = useTransition();
  const archived = deal.archivedAt !== null;

  // The notice comes from the URL after a redirect; drop it from the address bar so a reload
  // does not repeat it.
  useEffect(() => {
    if (initialNotice !== "") window.history.replaceState(null, "", `/app/deals/${deal.id}`);
  }, [initialNotice, deal.id]);

  function toggleArchive() {
    setActionError(undefined);
    startTransition(async () => {
      const result = await setDealArchived(orgId, deal.id, !archived, deal.version);
      setConfirming(false);
      if (result.ok) {
        setNotice(archived ? "Deal unarchived" : "Deal archived");
      } else {
        setNotice("");
        setActionError(result.formError ?? "Something went wrong. Please try again.");
      }
    });
  }

  function moveTo(stage: PipelineStage) {
    setActionError(undefined);
    setNotice("");
    startMove(async () => {
      const result = await moveDeal(orgId, deal.id, stage.id, deal.version);
      if (result.ok) {
        setNotice(`Moved to ${stage.name}`);
      } else {
        setActionError(result.conflict === true ? MOVE_CONFLICT_MESSAGE : result.message);
      }
    });
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <Link
        href="/app/deals"
        className="inline-flex min-h-10 w-fit items-center text-sm font-medium underline underline-offset-4"
      >
        Back to deals
      </Link>

      <p
        role="status"
        className="rounded-lg border border-border bg-muted px-3 py-2 text-sm empty:hidden"
      >
        {notice}
      </p>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {deal.name}
            </h1>
            {archived ? <Badge variant="secondary">Archived</Badge> : null}
          </div>
          <p className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere]">
            {formatMoney(deal.value, deal.currency)}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StageBadge name={deal.stage.name} type={deal.stage.type} />
            <span className="[overflow-wrap:anywhere]">in {deal.pipeline.name}</span>
            {deal.closedAt === null ? null : (
              <Badge variant="outline">
                {deal.stage.type === "WON" ? "Won" : "Lost"} <When value={deal.closedAt} />
              </Badge>
            )}
          </p>
        </div>
        {canEdit && !editing ? (
          <div className="flex flex-wrap items-center gap-2">
            {!archived && stages.length > 1 ? (
              <MoveMenu
                dealName={deal.name}
                currentStageId={deal.stageId}
                stages={stages}
                pending={moving}
                label="Move stage"
                onMove={moveTo}
              />
            ) : null}
            <EntityActions
              archived={archived}
              onEdit={() => {
                setNotice("");
                setActionError(undefined);
                setEditing(true);
              }}
              onArchive={() => {
                setActionError(undefined);
                setConfirming(true);
              }}
            />
          </div>
        ) : null}
      </div>

      {canEdit ? null : (
        <p className="text-sm text-muted-foreground">
          Only the owner or a manager can edit this deal.
        </p>
      )}

      <div role="alert" className="text-sm text-destructive empty:hidden">
        {actionError}
      </div>

      {editing ? (
        <section aria-labelledby="edit-heading" className="rounded-xl border border-border p-4">
          <h2 id="edit-heading" className="mb-4 text-lg font-semibold">
            Edit deal
          </h2>
          <DealForm
            mode="edit"
            orgId={orgId}
            deal={deal}
            members={members}
            currentUserId={currentUserId}
            canChooseOwner={canChooseOwner}
            announce={setNotice}
            onCancel={() => {
              setEditing(false);
            }}
            onDone={() => {
              setEditing(false);
              setNotice("Changes saved");
            }}
          />
        </section>
      ) : (
        <dl className="grid grid-cols-1 gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
          <Field label="Company">
            {deal.company === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/companies/${deal.company.id}`} className={LINK}>
                  {deal.company.name}
                </Link>
                {deal.company.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Primary contact">
            {deal.primaryContact === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/contacts/${deal.primaryContact.id}`} className={LINK}>
                  {deal.primaryContact.fullName}
                </Link>
                {deal.primaryContact.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Owner">{ownerName}</Field>
          <Field label="Expected close">
            {deal.expectedCloseDate === null ? "Not set" : formatCloseDate(deal.expectedCloseDate)}
          </Field>
          <Field label="Created">
            <When value={deal.createdAt} />
          </Field>
          <Field label="Last updated">
            <When value={deal.updatedAt} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <span className="whitespace-pre-wrap">{deal.description ?? "Not set"}</span>
          </Field>
        </dl>
      )}

      {tasksSection}

      {timelineSection}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirming(false);
        }}
        title={archived ? `Unarchive ${deal.name}?` : `Archive ${deal.name}?`}
        description={
          archived
            ? "It will appear in the active deals list again."
            : "It will be hidden from the active deals list. You can unarchive it later from the Archived filter."
        }
        confirmLabel={archived ? "Unarchive deal" : "Archive deal"}
        destructive={!archived}
        pending={pending}
        onConfirm={toggleArchive}
      />
    </main>
  );
}
