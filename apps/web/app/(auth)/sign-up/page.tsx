import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { SignUpForm } from "@/features/auth/sign-up-form";

export const metadata: Metadata = { title: "Create account | Atlas CRM" };

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading text-xl font-medium">Create account</h1>
        <CardDescription>Start using Atlas CRM with your email.</CardDescription>
      </CardHeader>
      <CardContent>
        <SignUpForm next={typeof next === "string" ? next : undefined} />
      </CardContent>
    </Card>
  );
}
