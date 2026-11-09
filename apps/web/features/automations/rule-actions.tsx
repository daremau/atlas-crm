"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AutomationRule } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { deleteAutomation, setAutomationEnabled } from "./actions";

/** Per-rule enable/disable and delete-with-confirmation controls (CRM-050). */
export function RuleActions({ orgId, rule }: { orgId: string; rule: AutomationRule }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (): void => {
    startTransition(async () => {
      const result = await setAutomationEnabled(orgId, rule.id, !rule.enabled, rule.version);
      if (!result.ok) {
        setError(result.formError ?? "The rule could not be changed.");
        return;
      }
      setError(null);
      router.refresh();
    });
  };

  const remove = (): void => {
    startTransition(async () => {
      const result = await deleteAutomation(orgId, rule.id);
      if (!result.ok) {
        setError(result.formError ?? "The rule could not be deleted.");
        setOpen(false);
        return;
      }
      router.push("/app/automations?notice=deleted");
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={pending}
          onClick={toggle}
          aria-label={`${rule.enabled ? "Disable" : "Enable"} ${rule.name}`}
        >
          {rule.enabled ? "Disable" : "Enable"}
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="lg"
          disabled={pending}
          onClick={() => {
            setOpen(true);
          }}
        >
          Delete
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete “${rule.name}”?`}
        description="The rule stops running and its execution history is removed. This cannot be undone."
        confirmLabel="Delete rule"
        pending={pending}
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
