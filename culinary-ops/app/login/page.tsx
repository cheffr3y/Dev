import { safeReturnTo } from "@/lib/auth/login-return";
import { LoginForm } from "./LoginForm";
import { Card } from "@/components/ui";
import { ShallotMark, Wordmark } from "@/components/Brand";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  return (
    <div className="ops-theme flex min-h-screen items-center justify-center bg-surface px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-brand text-white">
            <ShallotMark className="h-9 w-9" />
          </div>
          <h1 className="text-4xl leading-none text-brand">
            <Wordmark />
          </h1>
          <p className="mt-3 text-base text-ink">Built for the back of house.</p>
          <p className="mt-1 text-sm text-muted">angryshallot.com</p>
        </div>
        <Card className="p-6">
          <LoginForm returnTo={returnTo} />
        </Card>
        <p className="mt-5 text-center text-sm text-muted">
          Sign in with the email and password assigned by your administrator.
        </p>
      </div>
    </div>
  );
}
