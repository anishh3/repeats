// Google's own sign-in button (Google Identity Services). Starting the sign-in from this site is what makes
// Google's window name the site's address rather than Supabase's. Its script is fetched only after a press,
// so a guest who never presses sends Google nothing.
import { newNonce } from './nonce'

type GoogleId = {
  initialize: (options: { client_id: string; nonce: string; ux_mode: 'popup'; callback: (response: { credential: string }) => void }) => void
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void
}

const SCRIPT = 'https://accounts.google.com/gsi/client'
// A blocker can leave the request hanging instead of failing it.
const WAIT_MS = 8000

let library: Promise<GoogleId> | null = null

export function loadGoogle(): Promise<GoogleId> {
  library ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      clearTimeout(timer)
      script.remove()
      library = null
      reject(new Error('Google sign-in script did not load'))
    }
    const timer = setTimeout(fail, WAIT_MS)
    script.src = SCRIPT
    script.async = true
    script.onerror = fail
    script.onload = () => {
      const id = (window as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id
      if (!id) return fail()
      clearTimeout(timer)
      resolve(id)
    }
    document.head.append(script)
  })
  return library
}

// Google keeps one set of options per page, so only the button drawn last may be on screen.
export async function drawGoogleButton(box: HTMLElement, clientId: string, onToken: (token: string, nonce: string) => void): Promise<void> {
  const [id, nonce] = await Promise.all([loadGoogle(), newNonce()])
  if (!box.isConnected) return
  id.initialize({ client_id: clientId, nonce: nonce.hashed, ux_mode: 'popup', callback: (response) => onToken(response.credential, nonce.raw) })
  box.replaceChildren()
  // Google accepts widths from 200 to 400 pixels.
  const width = Math.min(400, Math.max(200, box.clientWidth))
  id.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', width, locale: 'en' })
}
