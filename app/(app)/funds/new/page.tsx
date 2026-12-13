import { requireUser } from "@/lib/auth/session";
import { NewFundForm } from "./new-fund-form";

export default async function NewFundPage() {
  const session = await requireUser();

  if (session.role !== "Admin") {
    return (
      <main className="mx-auto max-w-md p-8">
        <p className="text-muted-foreground">Only an admin can create a fund.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="mb-6 text-2xl font-semibold">New fund</h1>
      <NewFundForm />
    </main>
  );
}
