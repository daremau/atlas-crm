"use client";

import type { ComponentProps } from "react";
import type { Member } from "@atlas/contracts";
import { SelectField } from "@/components/form-parts";

type OwnerSelectProps = Omit<ComponentProps<typeof SelectField>, "children" | "label"> & {
  members: Member[];
  currentUserId: string;
  /** The record's current owner, kept selectable even if they have left the organization. */
  currentOwnerId?: string | null;
  label?: string;
};

/** Owner picker shared by companies, and later contacts and deals. `""` means unassigned. */
export function OwnerSelect({
  members,
  currentUserId,
  currentOwnerId = null,
  label = "Owner",
  ...selectProps
}: OwnerSelectProps) {
  const listed = currentOwnerId === null || members.some((m) => m.userId === currentOwnerId);
  return (
    <SelectField label={label} {...selectProps}>
      <option value="">Unassigned</option>
      {members.map((member) => (
        <option key={member.userId} value={member.userId}>
          {member.displayName}
          {member.userId === currentUserId ? " (you)" : ""}
        </option>
      ))}
      {listed ? null : <option value={currentOwnerId}>Former member</option>}
    </SelectField>
  );
}
