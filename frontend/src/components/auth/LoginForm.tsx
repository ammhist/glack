import { useState, FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

export function LoginForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const login = useAuthStore((s) => s.login);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-sidebar p-4">
      <div className="w-full max-w-md rounded-lg border border-channel-border bg-menu-bg p-8 shadow-lg">
        <h1 className="mb-2 text-center text-2xl font-bold text-sidebar-text">
          Welcome back!
        </h1>
        <p className="mb-6 text-center text-sidebar-muted">
          Sign in to continue to Glack
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="username"
              className="mb-1 block text-sm font-medium text-sidebar-text"
            >
              Username
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded border border-channel-border bg-channel px-3 py-2 text-sidebar-text placeholder:text-sidebar-muted focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
              required
              autoFocus
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1 block text-sm font-medium text-sidebar-text"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border border-channel-border bg-channel px-3 py-2 text-sidebar-text placeholder:text-sidebar-muted focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
              required
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded bg-sidebar-active py-2 font-medium text-white transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-sidebar-muted">
          Don't have an account?{' '}
          <Link
            to="/register"
            className="font-medium text-sidebar-active hover:underline"
          >
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
