import Link from "next/link";
import { ArrowLeft } from "@/components/ui/icons";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="kac-sheet p-8 max-w-md w-full text-center">
        <div className="font-mono text-3xl font-bold" style={{ color: "var(--gold-text)" }}>
          404
        </div>
        <h1 className="mt-2 text-xl font-bold tracking-tight">Page not found</h1>
        <p className="mt-1.5 text-sm" style={{ color: "var(--fg-secondary)" }}>
          That route does not exist in Kings Auto Complex. Return to the counter dashboard.
        </p>
        <Link href="/" className="kac-btn kac-btn-primary mt-5">
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>
    </main>
  );
}
