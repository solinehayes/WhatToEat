import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import LoginPage from './components/LoginPage.jsx';
import { supabase, signOut, usernameOf } from './supabase.js';
import './styles.css';

/** Shows the login page until there is a Supabase session, then the app. */
function Root() {
  const [session, setSession] = useState(undefined); // undefined = still checking

  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return undefined;
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (!session) return <LoginPage />;
  return (
    // keyed on the user so switching accounts resets all per-user state
    <App key={session.user.id} username={usernameOf(session.user)} onSignOut={signOut} />
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
