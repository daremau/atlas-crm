"use client";

import { format } from "date-fns";
import { useState, useTransition } from "react";
import { ROLES, assignableRoles, canManageMember } from "@atlas/contracts";
import type { Capability, Member, Role } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/features/organizations/roles";
import { changeMemberRole, removeMember } from "./actions";
import { initials } from "./permissions";

interface MembersListProps {
  orgId: string;
  members: Member[];
  currentUserId: string;
  capabilities: readonly Capability[];
}

type Pending =
  { kind: "role"; member: Member; role: Role } | { kind: "remove"; member: Member } | undefined;

function isRole(value: string): value is Role {
  return ROLES.some((role) => role === value);
}

/** The members of the current organization, with role and removal controls the caller may use. */
export function MembersList({ orgId, members, currentUserId, capabilities }: MembersListProps) {
  const [busy, startTransition] = useTransition();
  // The member whose action is awaiting confirmation (self-demotion or removal).
  const [confirming, setConfirming] = useState<Pending>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Shown while a role change is in flight, so the select does not jump back.
  const [announcement, setAnnouncement] = useState("");
  const [saving, setSaving] = useState<Record<string, Role>>({});
  const roles = assignableRoles(capabilities);

  function setError(userId: string, message: string | undefined) {
    setErrors((current) => {
      const others = Object.fromEntries(Object.entries(current).filter(([id]) => id !== userId));
      return message === undefined ? others : { ...others, [userId]: message };
    });
  }

  function run(
    userId: string,
    action: () => Promise<{ ok: boolean; error?: string }>,
    role: Role | undefined,
    success: string,
  ) {
    setError(userId, undefined);
    setAnnouncement("");
    if (role !== undefined) setSaving((current) => ({ ...current, [userId]: role }));
    startTransition(async () => {
      const result = await action();
      setSaving((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => id !== userId)),
      );
      setConfirming(undefined);
      if (result.ok) setAnnouncement(success);
      else setError(userId, result.error ?? "Something went wrong. Please try again.");
    });
  }

  function requestRoleChange(member: Member, role: Role) {
    if (role === member.role) return;
    if (member.userId === currentUserId) {
      setConfirming({ kind: "role", member, role });
      return;
    }
    run(
      member.userId,
      () => changeMemberRole(orgId, member.userId, role),
      role,
      `Role updated to ${roleLabel(role)}`,
    );
  }

  function confirm() {
    if (confirming === undefined) return;
    const { member } = confirming;
    if (confirming.kind === "role") {
      const { role } = confirming;
      run(
        member.userId,
        () => changeMemberRole(orgId, member.userId, role),
        role,
        `Role updated to ${roleLabel(role)}`,
      );
    } else {
      run(member.userId, () => removeMember(orgId, member.userId), undefined, "Member removed");
    }
  }

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {members.map((member) => {
          const isSelf = member.userId === currentUserId;
          const manageable = canManageMember(capabilities, member.role);
          const error = errors[member.userId];
          const selectId = `role-${member.userId}`;
          return (
            <li
              key={member.userId}
              className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-center"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3 md:min-w-48">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium"
                >
                  {initials(member.displayName)}
                </span>
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {member.displayName}
                    {isSelf ? (
                      <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
                        You
                      </span>
                    ) : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Joined{" "}
                    <time dateTime={member.joinedAt}>
                      {format(new Date(member.joinedAt), "d MMM yyyy")}
                    </time>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                {manageable ? (
                  <>
                    <label htmlFor={selectId} className="sr-only">
                      Role for {member.displayName}
                    </label>
                    <select
                      id={selectId}
                      value={saving[member.userId] ?? member.role}
                      disabled={busy}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (isRole(value)) requestRoleChange(member, value);
                      }}
                      className="h-10 min-w-36 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                    >
                      {roles.map((role) => (
                        <option key={role} value={role}>
                          {roleLabel(role)}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="outline"
                      size="lg"
                      disabled={busy}
                      onClick={() => {
                        setConfirming({ kind: "remove", member });
                      }}
                    >
                      Remove<span className="sr-only"> {member.displayName}</span>
                    </Button>
                  </>
                ) : (
                  <span className="rounded-md border border-border px-2 py-1 text-sm">
                    {roleLabel(member.role)}
                  </span>
                )}
              </div>
              <div role="alert" className="text-sm text-destructive empty:hidden md:basis-full">
                {error}
              </div>
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={confirming !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirming(undefined);
        }}
        title={
          confirming?.kind === "remove"
            ? `Remove ${confirming.member.displayName}?`
            : "Change your own role?"
        }
        description={
          confirming?.kind === "remove"
            ? `${confirming.member.displayName} will lose access to this organization immediately.${
                confirming.member.userId === currentUserId
                  ? " You will lose access to it yourself."
                  : ""
              }`
            : confirming?.kind === "role"
              ? `You are changing your own role to ${roleLabel(confirming.role)}. You will lose the ability to manage members.`
              : ""
        }
        confirmLabel={confirming?.kind === "remove" ? "Remove member" : "Change my role"}
        destructive
        pending={busy}
        onConfirm={confirm}
      />
    </>
  );
}
