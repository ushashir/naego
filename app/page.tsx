export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-8">
      <h1 className="text-2xl font-semibold">Naego</h1>
      <p className="text-muted-foreground">
        Joint contribution tracker. The app is still being built; see{" "}
        <code>docs/PLAN.md</code> for progress.
      </p>
    </main>
  );
}
