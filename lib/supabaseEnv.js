"use strict";
// Supabase's dashboard hands out NEXT_PUBLIC_* variable names. Accept those as
// fallbacks so the server works with either naming, and normalise the URL.
const env = process.env;
env.SUPABASE_URL = String(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
env.SUPABASE_ANON_KEY = String(
  env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
).trim();
module.exports = {};
