import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** False when client/.env.local is missing the Supabase settings. */
export const supabaseConfigured = Boolean(url && anonKey);

// The anon key is public by design: Row Level Security on each table decides
// what a logged-in user may read or write.
export const supabase = supabaseConfigured ? createClient(url, anonKey) : null;

// Supabase Auth needs an email, the app asks for a username: map one to the other.
const EMAIL_DOMAIN = 'recipees.local';

/** "soline" → "soline@recipees.local"; a full email is used as typed. */
export function usernameToEmail(username) {
  const name = username.trim().toLowerCase();
  return name.includes('@') ? name : `${name}@${EMAIL_DOMAIN}`;
}

export function usernameOf(user) {
  const email = (user && user.email) || '';
  return email.endsWith(`@${EMAIL_DOMAIN}`) ? email.slice(0, -EMAIL_DOMAIN.length - 1) : email;
}

export async function signIn(username, password) {
  const { error } = await supabase.auth.signInWithPassword({
    email: usernameToEmail(username),
    password,
  });
  if (error) {
    throw new Error(
      error.message === 'Invalid login credentials'
        ? "Nom d'utilisateur ou mot de passe incorrect."
        : error.message
    );
  }
}

export async function signOut() {
  await supabase.auth.signOut();
}
