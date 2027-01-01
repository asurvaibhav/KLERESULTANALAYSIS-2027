import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Layers,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { Button } from '@/src/components/ui';
import {
  runDiagnostics,
  type CheckResult,
  type DiagnosticsReport,
  type EdgeFunctionReachabilityStatus,
} from '@/src/features/diagnostics/diagnosticsService';
import { useAuthStore } from '@/src/store/authStore';

export const DiagnosticsPage: React.FC = () => {
  const { user, isAuthenticated } = useAuthStore();
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [loading, setLoading] = useState(true);

  const isAdmin =
    user?.roles?.includes('SUPER_ADMIN') || user?.roles?.includes('COLLEGE_ADMIN');

  const execute = async () => {
    setLoading(true);
    try {
      const res = await runDiagnostics();
      setReport(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void execute();
  }, [user]);

  if (isAuthenticated && !isAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Administrator Access Required</h2>
          <p className="text-sm text-slate-600">
            System diagnostics can only be inspected by institutional Super Administrators or
            College Administrators.
          </p>
          <Link to="/dashboard">
            <Button variant="secondary" className="w-full">
              Return to Dashboard
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const renderStatusBadge = (passed: boolean) => {
    return passed ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="w-3.5 h-3.5" />
        PASS
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        <AlertCircle className="w-3.5 h-3.5" />
        FAIL
      </span>
    );
  };

  const renderEdgeStatusBadge = (status: EdgeFunctionReachabilityStatus) => {
    if (status === 'deployed') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5" />
          deployed
        </span>
      );
    }
    if (status === 'blocked by CORS') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300">
          <AlertCircle className="w-3.5 h-3.5" />
          blocked by CORS
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        <AlertCircle className="w-3.5 h-3.5" />
        {status}
      </span>
    );
  };

  const renderCheckCard = (check: CheckResult, icon: React.ReactNode) => {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-slate-100 text-slate-700">{icon}</div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{check.title}</h3>
              <p className="text-xs text-slate-600 mt-0.5">{check.summary}</p>
            </div>
          </div>
          {renderStatusBadge(check.passed)}
        </div>

        {check.errorMessage && (
          <div className="p-2.5 rounded-lg bg-rose-50/80 border border-rose-200 text-xs text-rose-800 space-y-1">
            {check.errorCode && (
              <span className="font-mono font-bold uppercase text-[10px] bg-rose-200/60 px-1.5 py-0.5 rounded">
                Code: {check.errorCode}
              </span>
            )}
            <p>{check.errorMessage}</p>
          </div>
        )}

        {check.details && (
          <pre className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-[11px] font-mono text-slate-700 overflow-x-auto">
            {JSON.stringify(check.details, null, 2)}
          </pre>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Navigation & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <BrandLogo variant="icon" size="md" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  Supabase System Diagnostics
                </h1>
                <span className="text-xs font-mono bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded-md">
                  /diagnostics
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Real-time validation of environment, connectivity, schema, and read/write access.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => void execute()}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Re-run Checks
            </Button>
            {isAuthenticated ? (
              <Link to="/dashboard">
                <Button variant="secondary" size="sm">
                  <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                  Dashboard
                </Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button variant="secondary" size="sm">
                  <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
                  Sign In
                </Button>
              </Link>
            )}
          </div>
        </div>

        {/* Most Likely Cause Banner */}
        {report && (
          <div
            className={`p-4 rounded-xl border ${
              report.mostLikelyCause.startsWith('All systems operational')
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-3">
              <Server
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  report.mostLikelyCause.startsWith('All systems operational')
                    ? 'text-emerald-600'
                    : 'text-amber-600'
                }`}
              />
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Primary Diagnostic Conclusion
                </p>
                <p className="text-sm font-semibold leading-relaxed">
                  Most likely cause: {report.mostLikelyCause}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Section 1: Environment & Mode */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Layers className="w-4 h-4" />
            Environment & Runtime Configuration
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report && renderCheckCard(report.envCheck, <Server className="w-4 h-4" />)}
            {report && renderCheckCard(report.modeCheck, <Layers className="w-4 h-4" />)}
          </div>
        </div>

        {/* Section 2: Connection & Edge Functions */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Server className="w-4 h-4" />
            API & Edge Function Connectivity
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report && renderCheckCard(report.connectionCheck, <Database className="w-4 h-4" />)}
            {report && renderCheckCard(report.edgeFunctionsCheck, <Server className="w-4 h-4" />)}
          </div>

          {report && (
            <div className="space-y-2 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Edge Functions
                </h3>
                <span className="text-xs text-slate-500">
                  {report.edgeFunctionReachability.filter((r) => r.status === 'deployed').length} /{' '}
                  {report.edgeFunctionReachability.length} deployed
                </span>
              </div>
              {report.edgeFunctionReachability.some((r) => r.status === 'blocked by CORS') && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950">
                  Browser address{' '}
                  <code className="font-mono font-semibold">{report.browserOrigin}</code> is
                  blocked by CORS. Add this exact value to{' '}
                  <code className="font-mono font-semibold">ALLOWED_ORIGINS</code>:{' '}
                  <code className="font-mono font-semibold bg-amber-100 px-1.5 py-0.5 rounded">
                    {report.browserOrigin}
                  </code>
                </div>
              )}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4">Function</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.edgeFunctionReachability.map((fn) => (
                        <tr key={fn.name} className="hover:bg-slate-50/50">
                          <td className="py-2 px-4 font-mono font-medium text-slate-900">
                            {fn.name}
                          </td>
                          <td className="py-2 px-4">{renderEdgeStatusBadge(fn.status)}</td>
                          <td className="py-2 px-4 text-slate-600 font-mono text-[11px]">
                            {fn.details}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Session & Context */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            Session Authentication & Database Profile Context
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report && renderCheckCard(report.sessionCheck, <ShieldCheck className="w-4 h-4" />)}
            {report && renderCheckCard(report.contextCheck, <ShieldAlert className="w-4 h-4" />)}
          </div>
        </div>

        {/* Section 4: Core Tables Read Access */}
        {report && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Database className="w-4 h-4" />
                Core Database Tables Read Access (7. Core Schema Verification)
              </h2>
              <span className="text-xs text-slate-500">
                {report.readAccessChecks.filter((c) => c.passed).length} /{' '}
                {report.readAccessChecks.length} tables verified
              </span>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4">Database Table</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Row Count</th>
                      <th className="py-2.5 px-4">Error / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.readAccessChecks.map((row) => (
                      <tr key={row.table} className="hover:bg-slate-50/50">
                        <td className="py-2 px-4 font-mono font-medium text-slate-900">
                          {row.table}
                        </td>
                        <td className="py-2 px-4">{renderStatusBadge(row.passed)}</td>
                        <td className="py-2 px-4 font-mono text-right text-slate-700">
                          {row.count !== null ? row.count : '—'}
                        </td>
                        <td className="py-2 px-4 text-slate-500">
                          {row.errorMessage ? (
                            <span className="text-rose-600 font-medium">
                              {row.errorCode ? `[${row.errorCode}] ` : ''}
                              {row.errorMessage}
                            </span>
                          ) : (
                            <span className="text-slate-400">Accessible</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Section 5: Write Path Check */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Server className="w-4 h-4" />
            Database Write Path Roundtrip (8. Insert, Read, Delete)
          </h2>
          {report &&
            renderCheckCard(report.writePathCheck, <Database className="w-4 h-4" />)}
        </div>

        {/* Guidance Footer */}
        <div className="p-4 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-600 space-y-2">
          <p className="font-semibold text-slate-800">Administrator Instructions:</p>
          <ul className="list-disc list-inside space-y-1 text-slate-600">
            <li>
              If database tables are missing (<code className="font-mono text-slate-800">42P01</code>
              ), execute <code className="font-mono text-slate-800">10_clean_rebuild.sql</code> in the Supabase SQL Editor.
            </li>
            <li>
              If user context reports profile missing, execute{' '}
              <code className="font-mono text-slate-800">11_bootstrap_super_admin.sql</code> to link your
              Supabase Auth user ID to the <code className="font-mono text-slate-800">profiles</code> and{' '}
              <code className="font-mono text-slate-800">user_roles</code> tables.
            </li>
            <li>
              If Edge Functions return 404, deploy them from your terminal using{' '}
              <code className="font-mono text-slate-800">supabase functions deploy &lt;name&gt; --no-verify-jwt</code>.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
