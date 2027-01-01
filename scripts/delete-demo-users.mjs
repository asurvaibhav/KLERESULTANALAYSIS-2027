#!/usr/bin/env node

/**
 * scripts/delete-demo-users.mjs
 *
 * Local administrative utility to prune legacy demo/seed users from Supabase Auth.
 * Reads SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) from
 * your local shell environment. NEVER commit secrets or run this in client code.
 *
 * Usage:
 *   export SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"
 *   export SUPABASE_SECRET_KEY="YOUR_SECRET_KEY" (or SUPABASE_SERVICE_ROLE_KEY="...")
 *   export KEEP_EMAILS="admin@example.edu.in"
 *   node scripts/delete-demo-users.mjs
 */

import readline from 'readline';
import { createClient } from '@supabase/supabase-js';

const DEMO_EMAILS = new Set([
  'admin@kle.edu',
  'admin.mca@kle.edu',
  'admin.bba@kle.edu',
  'admin.mba@kle.edu',
  'coordinator@kle.edu',
  'incharge@kle.edu',
  'faculty@kle.edu',
  'superadmin@kle.edu',
  'ananya@kle.edu',
  'nikhil@kle.edu',
  'deepa@kle.edu',
  'faculty@klecollege.edu.in',
  'admin@klecollege.edu.in',
]);

const KEEP_EMAILS = new Set(
  process.env.KEEP_EMAILS
    ? process.env.KEEP_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    : []
);

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const secretKey =
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SERVICE_ROLE_KEY;

if (!supabaseUrl || !secretKey) {
  console.error('\nError: Missing required environment variables.');
  console.error('Please export SUPABASE_URL and SUPABASE_SECRET_KEY in your terminal before running this script.');
  console.error('\nExample:');
  console.error('  export SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"');
  console.error('  export SUPABASE_SECRET_KEY="your-secret-or-service-role-key"');
  console.error('  node scripts/delete-demo-users.mjs\n');
  process.exit(1);
}

const adminClient = createClient(supabaseUrl, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  console.log('\n--- Supabase Auth Demo User Cleanup ---');
  console.log(`Connecting to: ${supabaseUrl}`);
  console.log(`Protected administrative accounts: ${Array.from(KEEP_EMAILS).join(', ')}`);

  console.log('\nFetching user list from Supabase Auth Admin API...');
  const { data, error } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });

  if (error) {
    console.error(`Failed to fetch users: ${error.message} (Code: ${error.status || 'unknown'})`);
    process.exit(1);
  }

  const users = data.users || [];
  const matches = [];

  for (const u of users) {
    const email = (u.email || '').toLowerCase().trim();
    if (!email) continue;
    if (KEEP_EMAILS.has(email)) {
      console.log(`[PROTECTED] ${email} (ID: ${u.id}) - Skipping`);
      continue;
    }
    if (DEMO_EMAILS.has(email)) {
      matches.push({ id: u.id, email, createdAt: u.created_at });
    }
  }

  if (matches.length === 0) {
    console.log('\nNo matching demo users found in Supabase Auth. Nothing to delete.\n');
    process.exit(0);
  }

  console.log(`\nFound ${matches.length} demo user(s) scheduled for deletion:`);
  matches.forEach((m, idx) => {
    console.log(`  ${idx + 1}. ${m.email} (${m.id}) [Created: ${m.createdAt}]`);
  });

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  rl.question(
    '\nTo permanently delete these users, type DELETE and press Enter (or anything else to abort): ',
    async (answer) => {
      rl.close();
      if (answer.trim() !== 'DELETE') {
        console.log('Aborted. No users were deleted.\n');
        process.exit(0);
      }

      console.log('\nDeleting demo users...');
      let deletedCount = 0;
      let failedCount = 0;

      for (const m of matches) {
        try {
          const { error: delErr } = await adminClient.auth.admin.deleteUser(m.id);
          if (delErr) {
            console.error(`Failed to delete ${m.email}: ${delErr.message}`);
            failedCount += 1;
          } else {
            console.log(`Deleted ${m.email} (${m.id})`);
            deletedCount += 1;
          }
        } catch (err) {
          console.error(`Exception deleting ${m.email}: ${err.message}`);
          failedCount += 1;
        }
      }

      console.log(`\nCleanup complete: ${deletedCount} deleted, ${failedCount} failed.\n`);
    }
  );
}

main().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
