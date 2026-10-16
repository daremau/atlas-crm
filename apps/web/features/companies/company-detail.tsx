"use client";

import { format } from "date-fns";
import { cn } from "cn";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { Company, Member } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setCompanyArchived } from "./actions";
import { CompanyForm } from "./company-form";
import { safeWebUrl } from "./company-row";

interface CompanyDetailProps {
  orgId: string;
  company: Company;
  ownerName: string;
  members: Member[];
  currentUserId: string;
  canWrite: boolean;
  /** Set by the redirect after creating, e.g. "Company created". */
  initialNotice: string;
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function When({ value }: { value: string }) {
  return (
    <time dateTime={value} suppressHydrationWarning>
      {format(new Date(value), "d MMM yyyy, HH:mm")}
    </time>
  );
}

/** The company header and fields, with inline edit and archive/unarchive. */
export function CompanyDetail({
  orgId,
  company,
  ownerName,
  members,
  currentUserId,
  canWrite,
  initialNotice,
}: CompanyDetailProps) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const archived = company.archivedAt !== null;
  const website = safeWebUrl(company.website);

  // The notice comes from the URL after a redirect; drop it from the address bar so a reload
  // does not repeat it.
  useEffect(() => {
    if (initialNotice !== "") window.history.replaceState(null, "", `/app/companies/${company.id}`);
  }, [initialNotice, company.id]);

  function toggleArchive() {
    setActionError(undefined);
    startTransition(async () => {
      const result = await setCompanyArchived(orgId, company.id, !archived, company.version);
      setConfirming(false);
      if (result.ok) {
        setNotice(archived ? "Company unarchived" : "Company archived");
      } else {
        setNotice("");
        setActionError(result.formError ?? "Something went wrong. Please try again.");
      }
    });
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <Link
        href="/app/companies"
        className="inline-flex min-h-10 w-fit items-center text-sm font-medium underline underline-offset-4"
      >
        Back to companies
      </Link>

      <p
        role="status"
        className="rounded-lg border border-border bg-muted px-3 py-2 text-sm empty:hidden"
      >
        {notice}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {company.name}
          </h1>
          {archived ? <Badge variant="secondary">Archived</Badge> : null}
        </div>
        {canWrite && !editing ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              onClick={() => {
                setNotice("");
                setActionError(undefined);
                setEditing(true);
              }}
            >
              Edit
            </Button>
            <Button
              size="lg"
              variant={archived ? "outline" : "destructive"}
              onClick={() => {
                setActionError(undefined);
                setConfirming(true);
              }}
            >
              {archived ? "Unarchive" : "Archive"}
            </Button>
          </div>
        ) : null}
      </div>

      <div role="alert" className="text-sm text-destructive empty:hidden">
        {actionError}
      </div>

      {editing ? (
        <section aria-labelledby="edit-heading" className="rounded-xl border border-border p-4">
          <h2 id="edit-heading" className="mb-4 text-lg font-semibold">
            Edit company
          </h2>
          <CompanyForm
            mode="edit"
            orgId={orgId}
            company={company}
            members={members}
            currentUserId={currentUserId}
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
          <Field label="Owner">{ownerName}</Field>
          <Field label="Domain">{company.domain ?? "Not set"}</Field>
          <Field label="Website">
            {company.website === null ? (
              "Not set"
            ) : website === null ? (
              company.website
            ) : (
              <a
                href={website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4"
              >
                {company.website}
                <ExternalLink aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </Field>
          <Field label="Phone">{company.phone ?? "Not set"}</Field>
          <Field label="Industry">{company.industry ?? "Not set"}</Field>
          <Field label="Created">
            <When value={company.createdAt} />
          </Field>
          <Field label="Last updated">
            <When value={company.updatedAt} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <span className="whitespace-pre-wrap">{company.description ?? "Not set"}</span>
          </Field>
        </dl>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirming(false);
        }}
        title={archived ? `Unarchive ${company.name}?` : `Archive ${company.name}?`}
        description={
          archived
            ? "It will appear in the active companies list again."
            : "It will be hidden from the active companies list. You can unarchive it later from the Archived filter."
        }
        confirmLabel={archived ? "Unarchive company" : "Archive company"}
        destructive={!archived}
        pending={pending}
        onConfirm={toggleArchive}
      />
    </main>
  );
}
