import { z } from 'zod';
import { endpoint, getJSON, readBody, request } from '../protocol/http.mjs';
import { AppError, requireThat } from '../protocol/errors.mjs';

const identity = z.object({
  email: z.email().max(254).toLowerCase(),
  employee_id: z.string().min(1).max(64),
});

const login = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    password: z.string().min(1).max(256),
  })
  .strict();

export async function signInMeibook(url, input, signal) {
  const base = endpoint(url);
  const { protocol, hostname, origin } = new URL(base);
  const secure = protocol === 'https:';
  requireThat(
    secure || ['127.0.0.1', 'localhost', '[::1]'].includes(hostname),
    'Meibook sign-in requires HTTPS',
  );
  const body = login.parse(input);
  const originHeaders = { Origin: origin, 'X-Requested-With': 'employee-password-auth' };
  const auth = base + '/auth/password';
  const response = await request(auth + '/login', {
    headers: originHeaders,
    body,
    signal,
    timeout: 15000,
  });
  const prefix = secure ? '__Host-employee_session=' : 'employee_session_dev=';
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(prefix))
    ?.split(';')[0];
  const data = JSON.parse((await readBody(response)).toString());
  const { email, employee_id: employeeId } = identity.parse(data);
  const csrf = data.csrf_token;
  requireThat(
    cookie?.length > prefix.length &&
      /^[!-~]+$/.test(cookie) &&
      typeof csrf === 'string' &&
      /^[!-~]+$/.test(csrf),
    'Invalid Meibook session',
    502,
  );

  // Only the local service retains the cookie. Verify the active identity before each turn.
  async function logout() {
    try {
      const result = await request(auth + '/logout', {
        headers: { ...originHeaders, Cookie: cookie, 'X-CSRF-Token': csrf },
        body: {},
        timeout: 4500,
      });
      await result.body?.cancel();
      return { ok: true };
    } catch {
      return { local: true };
    }
  }
  if (email !== body.email || data.employee?.initial_password) {
    await logout();
    requireThat(email === body.email, 'Meibook account check failed', 401);
    throw new AppError('Change your initial password in Meibook before signing in', 403);
  }
  return {
    email,
    employeeId,
    logout,
    async authorize(target, signal) {
      requireThat(target === base, 'Sign in to this Meibook server first', 401);
      const headers = { Cookie: cookie };
      const current = await getJSON(auth + '/session', { headers, signal, timeout: 10000 });
      requireThat(
        current.email?.toLowerCase() === email &&
          current.employee_id === employeeId &&
          !current.employee?.initial_password,
        'Sign in to Meibook again',
        401,
      );
      return headers;
    },
  };
}
