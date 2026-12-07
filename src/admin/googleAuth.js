// Google sign-in, used only to prove to the uploader Worker that it's the
// owner making changes. It asks for the account's email and nothing else.
const SCOPES = 'openid email'

export class SignInExpired extends Error {
  constructor() {
    super('Your Google sign-in expired. Sign in again to continue.')
  }
}

export function signIn(clientId) {
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2
    if (!oauth2) {
      reject(new Error('Google sign-in did not load. Check your connection and reload the page.'))
      return
    }
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: res => {
        if (res.error) return reject(new Error(res.error_description || res.error))
        resolve({ token: res.access_token, expiresAt: Date.now() + Number(res.expires_in) * 1000 })
      },
      error_callback: err => {
        reject(new Error(err?.type === 'popup_closed' ? 'Sign-in window was closed.' : 'Google sign-in failed.'))
      },
    })
    client.requestAccessToken()
  })
}

export function signOut(token) {
  window.google?.accounts?.oauth2?.revoke(token, () => {})
}
