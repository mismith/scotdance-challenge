import type { Auth } from 'firebase-admin/auth'
import type { Request } from 'firebase-functions/v2/https'
import type { Response } from 'express'

/** Maintenance reads and writes every challenge: only a verified Firebase admin may run it. */
export async function authorizeMaintenance(req: Request, res: Response, auth: Auth): Promise<boolean> {
  res.set('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.set('Allow', 'POST').status(405).send('Use POST with an administrator ID token.')
    return false
  }
  const bearer = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')
  if (!bearer) {
    res.status(401).send('Authentication required.')
    return false
  }
  let token
  try {
    token = await auth.verifyIdToken(bearer[1], true)
  } catch {
    res.status(401).send('Invalid or expired authentication.')
    return false
  }
  if (token.admin !== true) {
    res.status(403).send('Administrators only.')
    return false
  }
  return true
}
