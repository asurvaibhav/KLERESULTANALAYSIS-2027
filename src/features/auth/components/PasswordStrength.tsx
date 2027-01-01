import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/src/lib/format';

export const PASSWORD_RULES = [
  { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { label: 'One uppercase letter (A–Z)', test: (p: string) => /[A-Z]/.test(p) },
  { label: 'One lowercase letter (a–z)', test: (p: string) => /[a-z]/.test(p) },
  { label: 'One number (0–9)', test: (p: string) => /\d/.test(p) },
  {
    label: 'One special character (!@#$...)',
    test: (p: string) => /[^A-Za-z0-9]/.test(p),
  },
];

export function evaluatePasswordStrength(password: string) {
  const passed = PASSWORD_RULES.filter((r) => r.test(password)).length;
  const label =
    passed <= 2 ? 'Weak' : passed <= 4 ? 'Fair' : 'Strong';
  const color =
    passed <= 2
      ? 'bg-danger'
      : passed <= 4
      ? 'bg-warning'
      : 'bg-success';
  const textColor =
    passed <= 2
      ? 'text-danger'
      : passed <= 4
      ? 'text-[#B27300]'
      : 'text-success';
  return { passed, total: PASSWORD_RULES.length, label, color, textColor };
}

export const PasswordStrength: React.FC<{ password: string }> = ({
  password,
}) => {
  const { passed, total, label, color, textColor } =
    evaluatePasswordStrength(password);

  return (
    <div className="space-y-2.5 pt-1">
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-ink-500 font-bold">Password strength</span>
          <span className={cn('font-bold', textColor)}>
            {password ? label : 'Enter password'}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {Array.from({ length: total }).map((_, idx) => (
            <div
              key={idx}
              className={cn(
                'h-1.5 rounded-full transition-colors',
                idx < passed ? color : 'bg-[#ECECEC]'
              )}
            />
          ))}
        </div>
      </div>

      <ul className="space-y-1">
        {PASSWORD_RULES.map((rule) => {
          const ok = rule.test(password);
          return (
            <li
              key={rule.label}
              className={cn(
                'flex items-center gap-1.5 text-[12px]',
                ok ? 'text-success font-bold' : 'text-ink-500'
              )}
            >
              {ok ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <span className="h-3 w-3 rounded-full border border-ink-300 shrink-0" aria-hidden="true" />
              )}
              <span>{rule.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
