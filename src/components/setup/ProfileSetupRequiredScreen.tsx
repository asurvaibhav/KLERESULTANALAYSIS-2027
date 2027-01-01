import React from 'react';
import { AlertCircle, Copy, CheckCircle2, RefreshCw, LogOut, Terminal } from 'lucide-react';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { Button } from '@/src/components/ui';
import { useAuthStore } from '@/src/store/authStore';

interface ProfileSetupRequiredScreenProps {
  email?: string | null;
}

export function ProfileSetupRequiredScreen({
  email,
}: ProfileSetupRequiredScreenProps): React.JSX.Element {
  const [copied, setCopied] = React.useState(false);
  const clearSession = useAuthStore((s) => s.clearSession);

  const displayEmail = email || 'your-email@klecollege.edu.in';
  const bootstrapSnippet = `v_email TEXT := '${displayEmail}';`;

  const handleCopy = () => {
    void navigator.clipboard.writeText(bootstrapSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReload = () => {
    window.location.reload();
  };

  const handleSignOut = async () => {
    clearSession();
    window.location.href = '/login';
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-2xl bg-slate-800 border border-slate-700 rounded-xl shadow-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-4 pb-6 border-b border-slate-700">
          <BrandLogo size="md" />
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              KLE College Result Analysis System
            </h1>
            <p className="text-sm text-slate-400">
              Institutional Profile Setup Required
            </p>
          </div>
        </div>

        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-amber-300">
              Your account is not set up in the database yet
            </p>
            <p className="text-slate-300 mt-1">
              You authenticated successfully with Supabase Auth as{' '}
              <strong className="text-white font-mono">{displayEmail}</strong>, but there is no
              corresponding active row in the <code className="text-sky-300 font-mono">public.profiles</code> table.
            </p>
          </div>
        </div>

        <div className="bg-slate-900/80 rounded-lg p-4 border border-slate-700 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5 text-sky-400" />
            Required Next Step: Run Bootstrap SQL
          </h2>

          <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              Open your Supabase Dashboard for project <code className="text-sky-300">acttbjfshiidjowbmzvb</code>.
            </li>
            <li>
              Go to the <strong>SQL Editor</strong>.
            </li>
            <li>
              Open and run <code className="text-sky-300 font-mono">database/updated query/11_bootstrap_super_admin.sql</code>.
            </li>
            <li>
              Verify that <code className="text-sky-300 font-mono">v_email</code> matches your email:
            </li>
          </ol>

          <div className="flex items-center justify-between bg-slate-950 p-3 rounded-md font-mono text-xs border border-slate-800">
            <span className="text-emerald-400">{bootstrapSnippet}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="text-slate-400 hover:text-white flex items-center gap-1 transition-colors px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px]"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Snippet</span>
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] text-slate-400">
            This will create your profile record, grant the <code className="text-sky-300">SUPER_ADMIN</code> role,
            and activate your account.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-700">
          <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
            <LogOut className="w-4 h-4 mr-1.5" />
            Sign Out
          </Button>
          <Button variant="primary" size="sm" onClick={handleReload}>
            <RefreshCw className="w-4 h-4 mr-1.5" />
            Reload Page
          </Button>
        </div>
      </div>
    </div>
  );
}
