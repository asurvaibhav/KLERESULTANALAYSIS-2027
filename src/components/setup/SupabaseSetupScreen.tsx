import React from 'react';
import { AlertCircle, CheckCircle2, Copy, Database, RefreshCw, Server } from 'lucide-react';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { AI_STUDIO_ENV_HINT, type MissingEnvVariable } from '@/src/config/env';

interface SupabaseSetupScreenProps {
  missingVariables: MissingEnvVariable[];
}

export function SupabaseSetupScreen({
  missingVariables,
}: SupabaseSetupScreenProps): React.JSX.Element {
  const [copiedVar, setCopiedVar] = React.useState<string | null>(null);

  const handleCopy = (text: string, varName: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedVar(varName);
    setTimeout(() => {
      setCopiedVar(null);
    }, 2000);
  };

  const handleReload = () => {
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-2xl bg-slate-800 border border-slate-700 rounded-xl shadow-2xl p-6 sm:p-8">
        <div className="flex items-center gap-4 mb-6 pb-6 border-b border-slate-700">
          <BrandLogo size="md" />
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              KLE College Result Analysis System
            </h1>
            <p className="text-sm text-slate-400">
              Supabase database credentials required
            </p>
          </div>
        </div>

        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-4 mb-6 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-amber-300">
              Live Database Mode Required
            </p>
            <p className="text-slate-300 mt-1">
              All mock adapters and in-memory test data have been removed. The application requires direct connectivity to your Supabase PostgreSQL backend.
            </p>
          </div>
        </div>

        <div className="space-y-4 mb-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Missing Environment Variables
          </h2>

          <div className="space-y-3">
            {missingVariables.map((item) => (
              <div
                key={item.name}
                className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-3 sm:p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-rose-400">
                    {item.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.name, item.name)}
                    className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700"
                  >
                    {copiedVar === item.name ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs font-medium text-amber-300 mt-1">{item.reason}</p>
                <p className="text-xs text-slate-400 mt-1">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900/60 rounded-lg p-4 border border-slate-700/50 mb-6">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-2">
            <Database className="w-3.5 h-3.5" />
            Quick Setup Guide
          </h3>
          <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside">
            <li>{AI_STUDIO_ENV_HINT}</li>
            <li>
              Reload the application once the variable is saved.
            </li>
            <li>
              Run <code className="text-sky-300">database/updated query/10_clean_rebuild.sql</code> and{' '}
              <code className="text-sky-300">database/updated query/11_bootstrap_super_admin.sql</code> in the Supabase SQL Editor if your database is not rebuilt yet.
            </li>
          </ol>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-700">
          <a
            href="/diagnostics"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-sky-300 transition-colors"
          >
            <Server className="w-3.5 h-3.5" />
            Open System Diagnostics (/diagnostics)
          </a>
          <button
            type="button"
            onClick={handleReload}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors shadow-sm"
          >
            <RefreshCw className="w-4 h-4" />
            Reload Page
          </button>
        </div>
      </div>
    </div>
  );
}
