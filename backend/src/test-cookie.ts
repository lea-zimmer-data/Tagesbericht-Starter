// Nur für Tests: gültig verschlüsseltes Sitzungscookie mit beliebigem Inhalt.
import secureSession from '@fastify/secure-session';
import Fastify from 'fastify';
import { SESSION_COOKIE } from './auth.js';

export async function cookieMit(
  sessionKey: string,
  data: { benutzerId: string; orgId: string },
): Promise<string> {
  const helper = Fastify();
  await helper.register(secureSession, {
    key: Buffer.from(sessionKey, 'hex'),
    cookieName: SESSION_COOKIE,
  });
  helper.get('/', async (request) => {
    request.session.set('benutzerId', data.benutzerId);
    request.session.set('orgId', data.orgId);
    return 'ok';
  });
  const res = await helper.inject({ method: 'GET', url: '/' });
  await helper.close();
  return res.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
}
