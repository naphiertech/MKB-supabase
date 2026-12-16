import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  KeyRound,
  Loader2,
  MapPin,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { BRANDING } from '../../config/branding';
import { getMfaState, verifyTotpChallenge } from '../../services/auth/authSecurity';

interface MfaChallengeProps {
  onVerified: () => void;
  onSignOut: () => void;
}

const MFA_CODE_LENGTH = 6;

const MFA_STEPS = [
  {
    step: 1,
    title: 'Open your authenticator app',
    description: 'Launch Google Authenticator, Microsoft Authenticator, or Authy on your registered phone.',
    icon: Smartphone,
  },
  {
    step: 2,
    title: `Locate ${BRANDING.appName}`,
    description: 'Find your account entry and read the active 6-digit code (refreshes every 30 seconds).',
    icon: KeyRound,
  },
  {
    step: 3,
    title: 'Enter & verify',
    description: 'Type or paste the 6-digit code on the right to unlock your session.',
    icon: ShieldCheck,
  },
] as const;

export function MfaChallenge({ onVerified, onSignOut }: MfaChallengeProps) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getMfaState()
      .then((state) => {
        if (!active) return;
        setFactorId(state.factorId);
        if (!state.factorId) {
          setError('No verified authenticator is available for this account.');
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load authenticator settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();
    if (!factorId) return;
    setVerifying(true);
    setError(null);
    try {
      await verifyTotpChallenge(factorId, code);
      onVerified();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'The verification code is invalid or expired.');
    } finally {
      setVerifying(false);
    }
  }

  const activeDigitIndex = Math.min(code.length, MFA_CODE_LENGTH - 1);

  return (
    <motion.div
      className="flex min-h-screen w-full flex-col overflow-x-clip bg-white text-foreground lg:flex-row font-[Geist,sans-serif]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      {/* Left brand & step-guide panel (mirrors Login.tsx split layout) */}
      <motion.aside
        initial={{ x: -60, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="relative hidden lg:flex lg:w-1/2 xl:w-[55%] overflow-hidden bg-gradient-to-br from-accent via-accent/60 to-white items-center justify-center p-12"
      >
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-32 -left-32 w-[420px] h-[420px] rounded-full bg-primary/20 blur-3xl" />
          <div className="absolute -bottom-40 -right-32 w-[480px] h-[480px] rounded-full bg-amber-500/15 blur-3xl" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full border border-primary/15" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[460px] h-[460px] rounded-full border border-primary/10" />
          <MapPin className="absolute top-16 right-24 w-5 h-5 text-primary/40" />
          <MapPin className="absolute bottom-24 left-24 w-4 h-4 text-primary/30" />
        </div>

        <div className="relative w-full max-w-md">
          <div className="text-center">
            <div className="ar-float inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-primary to-amber-500 shadow-[0_20px_50px_-12px_rgba(219,108,0,0.45)] mb-6">
              <ShieldCheck className="w-10 h-10 text-white" strokeWidth={2.25} />
            </div>
            <h2 className="text-3xl xl:text-4xl font-semibold tracking-tight text-foreground">
              Two-step security
              <span className="block mt-1 bg-gradient-to-r from-primary to-primary-hover bg-clip-text text-transparent">
                for your workspace
              </span>
            </h2>
            <p className="mt-3 text-sm text-muted-foreground leading-relaxed max-w-sm mx-auto">
              Follow these steps to retrieve your time-based verification token for {BRANDING.appName}.
            </p>
          </div>

          <ol className="mt-7 space-y-3" aria-label="How to get your verification code">
            {MFA_STEPS.map(({ step, title, description, icon: StepIcon }) => (
              <li
                key={step}
                className="flex items-start gap-3.5 rounded-xl border border-border bg-white/90 p-3.5 shadow-xs backdrop-blur-xs"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-mono font-bold text-white shadow-xs">
                  {step}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <StepIcon className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                    <span>{title}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{description}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-8 text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-primary/25 text-[11px] uppercase tracking-[0.18em] text-accent-foreground font-semibold shadow-sm">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              MKB Corp · Zamboanga
            </div>
          </div>
        </div>
      </motion.aside>

      {/* Right verification form panel */}
      <motion.main
        initial={{ x: 60, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="flex-1 flex items-center justify-center px-4 py-10 sm:py-12 bg-white relative"
      >
        <div className="w-full max-w-md">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-primary transition-colors mb-8 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to sign in
          </button>

          {/* Mobile brand */}
          <div className="lg:hidden flex items-center justify-center gap-3 mb-6">
            <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-primary to-amber-500 flex items-center justify-center shadow-[0_10px_25px_-8px_rgba(219,108,0,0.45)]">
              <ShieldCheck className="w-6 h-6 text-white" strokeWidth={2.25} aria-hidden="true" />
              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-foreground font-semibold tracking-tight text-lg">
                {BRANDING.appName}
              </span>
              <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-mono">
                MKB Corp · Zamboanga
              </span>
            </div>
          </div>

          <div className="mb-6">
            <h1 className="text-2xl sm:text-3xl font-semibold text-foreground tracking-tight">
              Authenticator verification
            </h1>
            <p className="text-sm text-muted-foreground mt-1.5">
              Enter the 6-digit code from your authenticator app to continue.
            </p>
          </div>

          {loading ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-panel-bg/60 px-4 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" aria-hidden="true" />
              <span>Loading authenticator…</span>
            </div>
          ) : (
            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="mfa-code"
                    className="block text-[11px] uppercase tracking-[0.14em] text-muted-foreground font-semibold"
                  >
                    Verification code
                  </label>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {code.length}/{MFA_CODE_LENGTH} digits
                  </span>
                </div>

                {/* Single accessible input overlaying 6 visual digit cells */}
                <div className="relative">
                  <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
                    {Array.from({ length: MFA_CODE_LENGTH }, (_, idx) => {
                      const digit = code[idx] ?? '';
                      const isActiveCell = inputFocused && idx === activeDigitIndex;
                      return (
                        <div
                          key={idx}
                          className={`h-12 sm:h-14 rounded-lg border font-mono text-xl font-semibold flex items-center justify-center transition ${
                            error
                              ? 'border-red-400 bg-red-50/40 text-red-900'
                              : isActiveCell
                              ? 'border-primary ring-2 ring-primary/15 bg-accent/25 text-foreground'
                              : digit
                              ? 'border-primary/50 bg-panel-bg/40 text-foreground'
                              : 'border-border bg-white text-muted-foreground/40'
                          }`}
                        >
                          {digit || (isActiveCell ? '|' : '·')}
                        </div>
                      );
                    })}
                  </div>
                  <input
                    id="mfa-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={MFA_CODE_LENGTH}
                    autoFocus
                    value={code}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, MFA_CODE_LENGTH))}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'mfa-challenge-error' : undefined}
                    className="absolute inset-0 h-full w-full cursor-text opacity-0"
                  />
                </div>
              </div>

              {/* Compact mobile step guide when left aside is hidden */}
              <details className="lg:hidden rounded-xl border border-border bg-panel-bg/60 px-3.5 py-2.5 text-xs text-muted-foreground">
                <summary className="flex cursor-pointer items-center justify-between font-semibold text-foreground select-none">
                  <span>Where do I get the 6-digit code?</span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                </summary>
                <ol className="mt-2.5 space-y-2 border-t border-border/70 pt-2.5">
                  {MFA_STEPS.map(({ step, title, description }) => (
                    <li key={step} className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-mono font-bold text-white">
                        {step}
                      </span>
                      <span>
                        <strong className="text-foreground">{title}:</strong> {description}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>

              {error && (
                <div
                  id="mfa-challenge-error"
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 border border-red-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <motion.button
                type="submit"
                disabled={verifying || !factorId || code.length !== MFA_CODE_LENGTH}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="w-full h-11 rounded-lg font-semibold text-sm inline-flex items-center justify-center gap-1.5 transition focus:outline-none focus:ring-4 disabled:opacity-60 bg-primary hover:bg-primary-hover active:bg-primary/90 text-white focus:ring-primary/25 shadow-[0_10px_25px_-8px_rgba(219,108,0,0.45)] cursor-pointer disabled:cursor-not-allowed"
              >
                {verifying ? 'Verifying…' : 'Verify and continue'}
                {!verifying && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </motion.button>

              <button
                type="button"
                onClick={onSignOut}
                className="h-10 w-full rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-panel-bg transition-colors cursor-pointer"
              >
                Sign out
              </button>
            </form>
          )}

          <div className="text-center mt-8 text-[11px] text-muted-foreground font-mono">
            {BRANDING.copyright}
          </div>
        </div>
      </motion.main>
    </motion.div>
  );
}
