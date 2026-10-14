export default function Loading() {
  return (
    <main
      className="flex flex-1 items-center justify-center px-4 py-16"
      aria-busy="true"
      aria-live="polite"
    >
      <p className="text-muted-foreground">Loading…</p>
    </main>
  );
}
