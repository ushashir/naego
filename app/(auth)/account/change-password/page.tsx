import { ChangePasswordForm } from "./change-password-form";

export default function ChangePasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-semibold">Change your password</h1>
          <p className="text-sm text-muted-foreground">Choose a new password to continue.</p>
        </div>
        <ChangePasswordForm />
      </div>
    </main>
  );
}
