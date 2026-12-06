#!/usr/bin/env node
'use strict';

/**
 * Push the whole local archive (data/weeks + data/manual) to Supabase.
 *
 *   node supabase-sync.cli.js [--week 2026-W49]
 *
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (env or repo-root .env).
 */

const { syncToSupabase } = require('./supabase-sync');

const argv = process.argv.slice(2);
const opts = { log: (m) => console.log(m) };
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--week') {
    opts.weeks = [argv[++i]];
    opts.manualIds = [];
  } else {
    console.error(`Unknown argument: ${argv[i]}`);
    process.exit(2);
  }
}

syncToSupabase(opts)
  .then((res) => {
    console.log(
      `Synced ${res.weeks} week(s), ${res.recipes} recipe(s); ${res.images} image(s) uploaded, ${res.imagesFailed.length} failed.`
    );
    res.imagesFailed.forEach((f) => console.log(`  ✗ ${f}`));
    process.exit(res.imagesFailed.length ? 1 : 0);
  })
  .catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
