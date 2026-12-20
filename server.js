import { meter } from './features/usage.js'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createVoiceSecret } from './features/host/realtime.js'
import { createHostServer } from './features/host/server.js'

const preview = process.argv.includes('--visita')
const port = Number(process.env.PORT || 4173)
const keyPath = join(homedir(), 'Library', 'Application Support', 'HABITA', 'clave.txt')

// Solo el servidor local lee la clave, al iniciar cada conversación.
async function voiceSecret() {
  let key = process.env.OPENAI_API_KEY?.trim()
  if (!key && process.platform === 'darwin') {
    try {
      key = (await readFile(keyPath, 'utf8')).trim()
    } catch (error) {
      if (error.code !== 'ENOENT') throw Object.assign(new Error('No se pudo leer la clave de voz.'), {status:503})
    }
  }
  return createVoiceSecret(key)
}

const options = preview ? await (await import('./features/host/showcase.js')).library() : {}
export const server = await createHostServer({voiceSecret, ...options})
meter.start()
server.listen(port, '127.0.0.1', () => console.log('HABITA · http://127.0.0.1:' + server.address().port))
