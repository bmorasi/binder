// ─── Supabase Server Client ───────────────────────────────────────────────────
// Server-side Supabase client for auth operations.
// Use the service-role client (supabaseAdmin) only in trusted server code —
// never expose the service-role key to the browser or mobile clients.

"use strict";

const { createClient } = require("@supabase/supabase-js");

require("./supabaseEnv");
const SUPABASE_URL      = process.env.SUPABASE_URL      || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn("[supabase] SUPABASE_URL or SUPABASE_ANON_KEY not set – Supabase client not configured");
}

// Public client (anon key) – safe for operations that respect RLS.
const supabase = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession:   false,
        detectSessionInUrl: false,
      },
    })
  : null;

// Admin client (service role key) – bypasses RLS, use only for server-side
// privileged operations (e.g. user management, verifying tokens without JWT secret).
// Falls back to null if service-role key is not configured.
const supabaseAdmin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession:   false,
        detectSessionInUrl: false,
      },
    })
  : null;

module.exports = { supabase, supabaseAdmin };
