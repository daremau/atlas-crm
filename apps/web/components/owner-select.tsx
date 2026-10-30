"use client";

import type { ComponentProps } from "react";
import type { Member } from "@atlas/contracts";
import { SelectField } from "@/components/form-parts";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ME } from "@/features/shared/list-params";

type OwnerSelectProps = Omit<ComponentProps<typeof SelectField>, "children" | "label"> & {
  members: Member[];
  currentUserId: string;
  /** The record's current owner, kept selectable even if they have left the organization. */
  currentOwnerId?: string | null;
  label?: string;
};

/** Owner picker shared by companies and contacts (and later deals). `""` means unassigned. */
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

/** The list filter: Anyone / Me / one member. `value` is `me`, a user id, or undefined (anyone). */
export function OwnerFilter({
  id,
  members,
  currentUserId,
  value,
  onChange,
  label = "Owner",
}: {
  id: string;
  members: Member[];
  currentUserId: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  label?: string;
}) {
  const others = members.filter((member) => member.userId !== currentUserId);
  const known =
    value === undefined || value === ME || members.some((member) => member.userId === value);
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        value={value ?? ""}
        onChange={(event) => {
          const next = event.target.value;
          onChange(next === "" ? undefined : next);
        }}
      >
        <option value="">Anyone</option>
        <option value={ME}>Me</option>
        {others.map((member) => (
          <option key={member.userId} value={member.userId}>
            {member.displayName}
          </option>
        ))}
        {known ? null : <option value={value}>Former member</option>}
      </NativeSelect>
    </div>
  );
}
