import { useState } from 'react';
import { signIn, supabaseConfigured } from '../supabase.js';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(username, password);
      // App picks up the new session through onAuthStateChange.
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="login__card" onSubmit={submit}>
        <h1>Connexion</h1>

        {!supabaseConfigured && (
          <p className="notice notice--error">
            Supabase n'est pas configuré : renseignez VITE_SUPABASE_URL et
            VITE_SUPABASE_ANON_KEY dans client/.env.local.
          </p>
        )}

        <label className="login__field">
          <span>Nom d'utilisateur</span>
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>

        <label className="login__field">
          <span>Mot de passe</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error && <p className="login__error" role="alert">{error}</p>}

        <button type="submit" className="login__submit" disabled={busy || !supabaseConfigured}>
          {busy ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </div>
  );
}
