import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { loginRequest, type AuthSession } from '../domain/authClient';
import { PAGE_HEADING, PRIMARY_BUTTON } from './styles';

interface LoginViewProps {
  onLoggedIn(session: AuthSession): void;
}

const INPUT = 'mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950';

export function LoginView({ onLoggedIn }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const session = await loginRequest(username, password);
      onLoggedIn(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inloggningen misslyckades.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 text-slate-950">
      <main className="w-full max-w-md rounded-xl border border-slate-300 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-900 ring-1 ring-teal-800/30">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className={PAGE_HEADING}>PPM snabbregistrering</h1>
            <p className="text-sm text-slate-700">Logga in med avdelnings- eller adminkonto.</p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="login-username" className="block text-sm font-semibold text-slate-900">
              Användarnamn
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={e => setUsername(e.target.value)}
              className={INPUT}
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-semibold text-slate-900">
              Lösenord
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              className={INPUT}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-rose-800 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-950">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className={`${PRIMARY_BUTTON} w-full disabled:opacity-60`}>
            {submitting ? 'Loggar in…' : 'Logga in'}
          </button>
        </form>
      </main>
    </div>
  );
}
