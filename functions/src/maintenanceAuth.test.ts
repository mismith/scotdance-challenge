import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeMaintenance } from './maintenanceAuth'

async function check(method: string, header?: string, claims?: object, invalid = false) {
  let status = 200
  let verified = false
  const headers: Record<string, string> = {}
  const res = {
    set: (key: string, value: string) => { headers[key] = value; return res },
    status: (value: number) => { status = value; return res },
    send: () => res,
  }
  const allowed = await authorizeMaintenance({ method, get: () => header } as any, res as any, {
    verifyIdToken: async (token: string, revoked: boolean) => {
      verified = true
      assert.equal(token, 'test-token')
      assert.equal(revoked, true)
      if (invalid) throw new Error('Expired, forged, revoked, or wrong-project token')
      return claims
    },
  } as any)
  return { allowed, status, verified, headers }
}

test('GET cannot trigger a rebuild, even with an admin token', async () => {
  const result = await check('GET', 'Bearer test-token', { admin: true })
  assert.equal(result.status, 405)
  assert.equal(result.headers.Allow, 'POST')
  assert.equal(result.verified, false)
})
test('missing, malformed and invalid credentials cannot trigger a rebuild', async () => {
  for (const header of [undefined, '', 'Basic test-token', 'Bearer token extra']) {
    const result = await check('POST', header)
    assert.equal(result.allowed, false)
    assert.equal(result.status, 401)
  }
  assert.equal((await check('POST', 'Bearer test-token', {}, true)).status, 401)
})
test('ordinary users and string-valued admin claims are refused', async () => {
  for (const claims of [{ uid: 'user' }, { admin: false }, { admin: 'true' }]) {
    const result = await check('POST', 'Bearer test-token', claims)
    assert.equal(result.allowed, false)
    assert.equal(result.status, 403)
  }
})
test('verified admin POST remains available and responses are never cached', async () => {
  const result = await check('POST', 'Bearer test-token', { uid: 'admin', admin: true })
  assert.equal(result.allowed, true)
  assert.equal(result.headers['Cache-Control'], 'no-store')
})
