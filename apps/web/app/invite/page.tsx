import type { Metadata } from "next";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { invitationTokenRequestSchema } from "@atlas/contracts";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { AcceptInvitation, InviteProblemCard } from "@/features/invitations/accept-invitation";
import { previewInvitationRequest } from "@/features/invitations/api";
import { roleLabel } from "@/features/organizations/roles";
import { ApiError } from "@/lib/api/errors";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invitation | Atlas CRM" };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm min-w-0">{children}</div>
    </main>
  );
}

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token: rawToken } = await searchParams;
  const parsed = invitationTokenRequestSchema.safeParse({ token: rawToken });
  if (!parsed.success)
    return (
      <Shell>
        <InviteProblemCard problem="not_found" />
      </Shell>
    );
  const { token } = parsed.data;

  // The proxy already redirects signed-out visitors; this is the independent re-check.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    redirect(`/sign-in?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  }

  let preview: Awaited<ReturnType<typeof previewInvitationRequest>>;
  try {
    preview = await previewInvitationRequest(token);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      redirect(`/sign-in?next=${encodeURIComponent(`/invite?token=${token}`)}`);
    }
    if (error.code === "INVITATION_NOT_FOUND" || error.code === "VALIDATION_FAILED") {
      return (
        <Shell>
          <InviteProblemCard problem="not_found" />
        </Shell>
      );
    }
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this invitation. Please try again."
        retryHref={`/invite?token=${encodeURIComponent(token)}`}
      />
    );
  }

  switch (preview.status) {
    case "expired":
      return (
        <Shell>
          <InviteProblemCard problem="expired" />
        </Shell>
      );
    case "accepted":
      return (
        <Shell>
          <InviteProblemCard problem="used" />
        </Shell>
      );
    case "revoked":
      return (
        <Shell>
          <InviteProblemCard problem="not_found" />
        </Shell>
      );
    case "pending":
      return (
        <Shell>
          <AcceptInvitation
            token={token}
            organizationName={preview.organizationName}
            inviterName={preview.inviterName}
            roleLabel={roleLabel(preview.role)}
            expiresAt={preview.expiresAt}
            expiresLabel={format(new Date(preview.expiresAt), "d MMM yyyy")}
          />
        </Shell>
      );
  }
}
