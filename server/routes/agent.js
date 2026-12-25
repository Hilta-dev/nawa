import { Router } from 'express';
import { parseTranscript } from '../services/agent.js';
import { verifySupabaseToken, bearerToken, checkRateLimit } from '../services/auth.js';

const router = Router();

//auth middleware part: require a valid Supabase login
async function requireAuth(req, res, next) {
  const token = bearerToken(req);
  const user = await verifySupabaseToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  //simple per-user rate limit part
  if (!checkRateLimit(user.id, 'parse', 30, 60000)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
  }
  req.user = user;
  next();
}

//parse part
router.post('/parse', requireAuth, async (req, res) => {
  const transcript = String(req.body?.transcript || '').trim();
  if (!transcript) {
    return res.status(400).json({ error: 'transcript is required' });
  }
  try {
    const result = await parseTranscript(transcript);
    res.json(result);
  } catch (err) {
    //log status + message; never log keys or audio content
    const status = err.status ?? 503;
    console.error('[agent/parse] error status=%s message=%s', status, err.message);
    res.status(503).json({ error: err.message || 'AI unavailable, try again' });
  }
});

export default router;
