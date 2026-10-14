import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { SignInForm } from "@/features/auth/sign-in-form";

export const metadata: Metadata = { title: "Sign in | Atlas CRM" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <h1 className="font-heading text-xl font-medium">Sign in</h1>
        <CardDescription>Welcome back to Atlas CRM.</CardDescription>
      </CardHeader>
      <CardContent>
        <SignInForm next={typeof next === "string" ? next : undefined} />
      </CardContent>
    </Card>
  );
}
