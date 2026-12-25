//auth part: verify a Supabase access token with the Supabase Auth server

function supabaseUrl() {
  return String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function supabaseKey() {
  //read env at call time so dotenv has loaded
  return String(
    process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim().replace(/^["']+|["']+$/g, '');
}

//returns the user object when the token is valid, otherwise null
export async function verifySupabaseToken(token) {
  const url = supabaseUrl();
  const key = supabaseKey();
  if (!url || !key || !token) return null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: key,
      },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user?.id ? user : null;
  } catch (err) {
    console.error('[auth] token check failed:', err.message);
    return null;
  }
}

//read the token from the Authorization header
export function bearerToken(req) {
  const header = String(req.headers?.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

//simple per-user rate limit part (in memory)
const buckets = new Map();

export function checkRateLimit(userId, scope = 'api', limit = 30, windowMs = 60000) {
  const now = Date.now();
  const key = `${scope}:${userId}`;
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}
