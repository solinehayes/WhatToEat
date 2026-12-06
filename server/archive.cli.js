#!/usr/bin/env node
'use strict';

/**
 * Archive a week's recipes to disk. Backstop for the opportunistic archiving the
 * app does on load — run it on a weekly cron so no week is missed.
 *
 *   node archive.cli.js [--week 2026-W38] [--force] [--concurrency 4]
 *   node archive.cli.js --images [--concurrency 4]
 *
 * With no --week, archives the current live week. --images instead downloads the
 * main image of every archived recipe that doesn't have one yet (all weeks).
 */

const { fetchMenu } = require('./hellofresh');
const { archiveWeek, archiveMissingImages, isWeekArchived } = require('./archive');
const { syncToSupabase, isConfigured } = require('./supabase-sync');

function parseArgs(argv) {
  const args = { force: false, images: false, concurrency: 4, week: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--force') args.force = true;
    else if (a === '--images') args.images = true;
    else if (a === '--week') args.week = argv[++i];
    else if (a === '--concurrency') args.concurrency = Number(argv[++i]) || 4;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return args;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));

  if (args.images) {
    console.log('Downloading missing recipe images…');
    const res = await archiveMissingImages({ concurrency: args.concurrency });
    console.log(`${res.written}/${res.checked} image(s) written, ${res.failed.length} failed.`);
    for (const f of res.failed) console.log(`  ✗ ${f.week} ${f.name} (${f.id}): ${f.error}`);
    process.exit(res.failed.length ? 1 : 0);
  }

  const week = args.week || (await fetchMenu()).week;
  if (!week) {
    console.error('Could not determine the week to archive.');
    process.exit(1);
  }

  console.log(`Archiving ${week}${args.force ? ' (--force)' : ''}…`);
  const res = await archiveWeek(week, {
    force: args.force,
    concurrency: args.concurrency,
  });

  if (res.skipped) {
    console.log(`${week} already archived — nothing to do.`);
  }

  if (!res.skipped) {
    console.log(
      `${res.week}: ${res.written}/${res.recipeCount} recipe(s) written, ${res.failed.length} failed; ` +
        `${res.images} image(s) written, ${res.imagesFailed.length} failed.`
    );
    for (const f of res.failed) console.log(`  ✗ ${f.name} (${f.id}): ${f.error}`);
    for (const f of res.imagesFailed) console.log(`  ✗ image ${f.name} (${f.id}): ${f.error}`);
  }

  // Mirror the week to Supabase too (idempotent, so also after a skip).
  let syncFailed = false;
  if (isConfigured() && isWeekArchived(res.week)) {
    try {
      const s = await syncToSupabase({ weeks: [res.week], manualIds: [] });
      console.log(`Supabase: ${s.recipes} recipe(s) synced, ${s.images} image(s) uploaded.`);
      s.imagesFailed.forEach((f) => console.log(`  ✗ ${f}`));
    } catch (err) {
      syncFailed = true;
      console.error(`Supabase sync failed: ${err.message}`);
    }
  }

  const failed = !res.skipped && (res.failed.length || res.imagesFailed.length);
  process.exit(failed || syncFailed ? 1 : 0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
