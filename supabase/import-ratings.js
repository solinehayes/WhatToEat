#!/usr/bin/env node
'use strict';

/**
 * Print the SQL that copies the old shared ratings (data/ratings.json) onto one
 * Supabase account. Paste the output into Supabase → SQL Editor and run it.
 *
 *   node supabase/import-ratings.js <username> > /tmp/ratings.sql
 *
 * Re-running is safe: existing ratings of that user are overwritten.
 */

const fs = require('fs');
const path = require('path');

const username = (process.argv[2] || '').trim().toLowerCase();
if (!/^[a-z0-9._-]+$/.test(username)) {
  console.error('Usage: node supabase/import-ratings.js <username>');
  process.exit(2);
}

const file = path.join(process.env.RECIPEES_DATA_DIR || path.join(__dirname, '..', 'data'), 'ratings.json');
const ratings = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = Object.entries(ratings).filter(
  ([id, r]) => /^[a-f0-9]{24}$/.test(id) && (r === 'star' || r === 'down')
);

const json = JSON.stringify(Object.fromEntries(rows)).replace(/'/g, "''");

process.stdout.write(`-- ${rows.length} rating(s) from data/ratings.json → ${username}
insert into public.ratings (user_id, recipe_id, rating)
select u.id, r.key, r.value
from auth.users u, jsonb_each_text('${json}'::jsonb) r
where u.email = '${username}@recipees.local'
on conflict (user_id, recipe_id) do update set rating = excluded.rating, updated_at = now();
`);
