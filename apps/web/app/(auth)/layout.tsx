import { Brand } from "@/components/brand";

export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--accent),transparent_70%)] px-4 py-12">
      <div className="flex w-full max-w-md flex-col items-center gap-6">
        <Brand />
        <div className="w-full [&_[data-slot=card]]:[--card-spacing:--spacing(6)]">{children}</div>
      </div>
    </main>
  );
}
