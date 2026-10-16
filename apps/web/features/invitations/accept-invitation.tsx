"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { signOut } from "@/features/auth/actions";
import { acceptInvitation } from "./actions";
import { inviteProblemCopy } from "./messages";
import type { InviteProblem } from "./messages";

/** A terminal state of the invitation page (nothing left to accept). */
export function InviteProblemCard({
  problem,
  requestId,
}: {
  problem: InviteProblem;
  requestId?: string | undefined;
}) {
  const copy = inviteProblemCopy(
    problem,
    requestId === undefined ? "" : ` (Reference: ${requestId})`,
  );
  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading text-xl font-medium">{copy.title}</h1>
        <CardDescription>{copy.message}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {problem === "mismatch" ? (
          <form action={signOut}>
            <Button type="submit" size="lg" className="w-full">
              Sign out
            </Button>
          </form>
        ) : null}
        <Link
          href="/app"
          className="inline-flex min-h-10 items-center justify-center text-sm font-medium underline underline-offset-4"
        >
          {problem === "member" ? "Go to your organizations" : "Open Atlas CRM"}
        </Link>
      </CardContent>
    </Card>
  );
}

interface AcceptInvitationProps {
  token: string;
  organizationName: string;
  inviterName: string | null;
  roleLabel: string;
  expiresLabel: string;
  expiresAt: string;
}

/** The pending invitation: who invited you, to what, and the Accept button. */
export function AcceptInvitation({
  token,
  organizationName,
  inviterName,
  roleLabel,
  expiresLabel,
  expiresAt,
}: AcceptInvitationProps) {
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<{ problem: InviteProblem; requestId?: string }>();

  if (failure !== undefined && failure.problem !== "error") {
    return <InviteProblemCard problem={failure.problem} requestId={failure.requestId} />;
  }

  function accept() {
    setFailure(undefined);
    startTransition(async () => {
      // On success the action redirects and never returns.
      const result = await acceptInvitation(token);
      setFailure({
        problem: result.problem,
        ...(result.requestId === undefined ? {} : { requestId: result.requestId }),
      });
    });
  }

  const error =
    failure === undefined
      ? undefined
      : inviteProblemCopy(
          "error",
          failure.requestId === undefined ? "" : ` (Reference: ${failure.requestId})`,
        );

  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading text-xl font-medium [overflow-wrap:anywhere]">
          {inviterName === null ? "You have been invited" : `${inviterName} invited you`} to join{" "}
          <strong>{organizationName}</strong> as <strong>{roleLabel}</strong>
        </h1>
        <CardDescription>
          This invitation expires on <time dateTime={expiresAt}>{expiresLabel}</time>.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div role="alert" className="text-sm text-destructive empty:hidden">
          {error?.message}
        </div>
        <Button size="lg" disabled={pending} onClick={accept}>
          {pending ? "Accepting…" : "Accept invitation"}
        </Button>
      </CardContent>
    </Card>
  );
}
