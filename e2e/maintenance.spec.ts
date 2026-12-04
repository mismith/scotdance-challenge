import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'

const require = createRequire(new URL('../functions/package.json', import.meta.url))
const { initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { getFirestore } = require('firebase-admin/firestore')

test('statistics rebuild rejects other callers and still works for an authenticated admin', async ({ request }) => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Maintenance regression test requires local Firebase emulators.')
  }
  const projectId = 'scotdance-challenge'
  const id = `maintenance-${randomUUID()}`
  const app = initializeApp({ projectId }, id)
  const db = getFirestore(app)
  const auth = getAuth(app)
  const url = `http://127.0.0.1:5001/${projectId}/us-central1/syncAggregateStatistics?challengeId=${id}&groupId=${id}&participantId=${id}`
  const token = async (admin: boolean) => {
    const uid = `${id}-${admin}`
    await auth.createUser({ uid })
    await auth.setCustomUserClaims(uid, { admin })
    const response = await request.post(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=emulator-only`, {
      data: { token: await auth.createCustomToken(uid), returnSecureToken: true },
    })
    expect(response.ok()).toBeTruthy()
    return (await response.json()).idToken as string
  }
  try {
    const createdBy = `${id}-true`
    await db.doc(`challenges/${id}`).set({ name: 'Synthetic maintenance test', private: true, createdBy, $total: 999, $count: 999 })
    await db.doc(`groups/${id}`).set({ name: 'Synthetic group', challengeId: id, createdBy })
    await db.doc(`participants/${id}`).set({ name: 'Synthetic dancer', challengeId: id, groupId: id, createdBy })
    expect((await request.get(url)).status()).toBe(405)
    expect((await request.post(url)).status()).toBe(401)
    expect((await request.post(url, { headers: { Authorization: 'Bearer invalid' } })).status()).toBe(401)
    expect((await request.post(url, { headers: { Authorization: `Bearer ${await token(false)}` } })).status()).toBe(403)
    expect((await db.doc(`challenges/${id}`).get()).get('$total')).toBe(999)
    // Let the normal trigger finish before asking maintenance to repair the stale baseline.
    await db.doc(`entries/${id}`).set({ challengeId: id, groupId: id, participantId: id, createdBy, value: 7 })
    await expect.poll(async () => (await db.doc(`challenges/${id}`).get()).get('$total'), { timeout: 15_000 }).toBe(1006)
    const result = await request.post(url, { headers: { Authorization: `Bearer ${await token(true)}` } })
    expect(result.status()).toBe(200)
    expect((await result.json()).challenges[id]).toMatchObject({ $total: 7, $count: 1, $dancers: 1 })
    await expect.poll(async () => (await db.doc(`challenges/${id}`).get()).get('$total')).toBe(7)
  } finally {
    await db.terminate()
  }
})
