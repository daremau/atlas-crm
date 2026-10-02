import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Atlas CRM</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        A multi-tenant CRM for small sales teams: contacts, companies, deals and tasks in one place.
      </p>
      <Button size="lg" nativeButton={false} render={<Link href="/sign-in" />}>
        Sign in
      </Button>
    </main>
  );
}
