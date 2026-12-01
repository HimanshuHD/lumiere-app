import { readTestStackStatus } from './test-stack-status.mjs';

const config = readTestStackStatus();
const deadline = Date.now() + 90_000;
while (true) {
  const response = await fetch(new URL('/functions/v1/finalize-user-document-upload', config.API_URL), { method: 'POST', headers: { Authorization: `Bearer ${config.ANON_KEY}`, apikey: config.ANON_KEY }, signal: AbortSignal.timeout(3000) }).catch(() => null);
  const body = await response?.json().catch(() => null);
  // A generic gateway 401 does not prove the function worker booted successfully.
  if (response?.status === 401 && body?.error === 'Your sign-in session is invalid or expired.') break;
  if (Date.now() > deadline) throw new Error('Local upload function did not become ready. Check the local function runtime.');
  await new Promise(resolve => setTimeout(resolve, 500));
}
console.log('Local upload function is ready.');
