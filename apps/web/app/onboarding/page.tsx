import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { listOrganizations } from "@/features/organizations/api";
import { CreateOrganizationForm } from "@/features/organizations/create-organization-form";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Create an organization | Atlas CRM" };

export default async function OnboardingPage() {
  // The list only decides the wording and whether "Cancel" is offered. If the API is down the
  // page must still render: the form then reports the failure, with a reference, on submit.
  let hasOrganizations = false;
  try {
    hasOrganizations = (await listOrganizations()).length > 0;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
  }

  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading text-xl font-medium">
          {hasOrganizations ? "Create an organization" : "Create your organization"}
        </h1>
        <CardDescription>
          {hasOrganizations
            ? "You will become its owner."
            : "Organizations hold your team's contacts, companies and deals."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CreateOrganizationForm canCancel={hasOrganizations} />
      </CardContent>
    </Card>
  );
}
