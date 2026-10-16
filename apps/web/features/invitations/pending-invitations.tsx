"use client";

import { format } from "date-fns";
import { useRef, useState, useTransition } from "react";
import type { Invitation } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/features/organizations/roles";
import { revokeInvitation } from "./actions";

/** Pending invitations with a Revoke button behind a confirmation dialog. */
export function PendingInvitations({
  orgId,
  invitations,
}: {
  orgId: string;
  invitations: Invitation[];
}) {
  const [busy, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<Invitation>();
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  function confirm() {
    if (confirming === undefined) return;
    const target = confirming;
    setError(undefined);
    setAnnouncement("");
    startTransition(async () => {
      const result = await revokeInvitation(orgId, target.id);
      setConfirming(undefined);
      if (result.ok) {
        setAnnouncement(`Invitation for ${target.email} revoked`);
        // The row (and the button that opened the dialog) is gone: keep keyboard users oriented.
        headingRef.current?.focus();
      } else {
        setError(result.error ?? "Something went wrong. Please try again.");
      }
    });
  }

  return (
    <section aria-labelledby="pending-heading" className="flex min-w-0 flex-col gap-3">
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <h2
        id="pending-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold tracking-tight outline-none focus-visible:underline"
      >
        Pending invitations
      </h2>
      <div role="alert" className="text-sm text-destructive empty:hidden">
        {error}
      </div>
      {invitations.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          No pending invitations
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {invitations.map((invitation) => (
            <li
              key={invitation.id}
              className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-center"
            >
              <div className="min-w-0 flex-1 md:min-w-48">
                <p className="font-medium [overflow-wrap:anywhere]">{invitation.email}</p>
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {roleLabel(invitation.role)}
                  {invitation.invitedBy ? ` · invited by ${invitation.invitedBy.displayName}` : ""}
                  {" · "}
                  {invitation.status === "expired" ? (
                    <span className="font-medium text-destructive">Expired</span>
                  ) : (
                    <>
                      Expires{" "}
                      <time dateTime={invitation.expiresAt}>
                        {format(new Date(invitation.expiresAt), "d MMM yyyy")}
                      </time>
                    </>
                  )}
                </p>
              </div>
              <Button
                variant="outline"
                size="lg"
                disabled={busy}
                onClick={() => {
                  setConfirming(invitation);
                }}
              >
                Revoke<span className="sr-only"> invitation for {invitation.email}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirming !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirming(undefined);
        }}
        title={`Revoke the invitation for ${confirming?.email ?? ""}?`}
        description="The link will stop working immediately. You can invite them again later."
        confirmLabel="Revoke invitation"
        destructive
        pending={busy}
        onConfirm={confirm}
      />
    </section>
  );
}
