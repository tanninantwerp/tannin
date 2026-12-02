// Stops a Cloudflare Workers Builds run before it builds if a build variable is
// missing, so a bad dashboard setting can never replace the live site.
// Usage: node ../../scripts/check-build-env.mjs web|admin
const app = process.argv[2];
const env = process.env;
const problems = [];

if (!env.NEXT_PUBLIC_SUPABASE_URL?.startsWith('https://')) {
  problems.push('NEXT_PUBLIC_SUPABASE_URL is missing or not https://');
}
if (!env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  problems.push('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing');
}
if (app === 'web') {
  const site = env.NEXT_PUBLIC_SITE_URL ?? '';
  const pk = env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '';
  if (!site.startsWith('https://')) problems.push('NEXT_PUBLIC_SITE_URL is missing or not https://');
  if (!pk.startsWith('pk_')) problems.push('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing');
  if (/^https:\/\/(www\.)?ta-nnin\.be\/?$/.test(site) && !pk.startsWith('pk_live_')) {
    problems.push('the live site needs a pk_live_ Stripe key');
  }
} else if (app !== 'admin') {
  problems.push(`unknown app "${app}" (use web or admin)`);
}

if (problems.length) {
  console.error(`Build variables not ready for ${app}:\n- ${problems.join('\n- ')}`);
  console.error('Set them in Cloudflare: Workers > the Worker > Settings > Build > Variables and secrets.');
  process.exit(1);
}
console.log(`Build variables OK for ${app}.`);
