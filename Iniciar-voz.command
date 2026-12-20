#!/bin/zsh -f
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -z "${OPENAI_API_KEY:-}" ]]; then
  read -rs 'OPENAI_API_KEY?Pega tu API key de OpenAI (oculta) y pulsa Enter: '
  print
  if [[ "$OPENAI_API_KEY" != sk-* ]]; then
    print 'Se necesita una clave de proyecto de https://platform.openai.com/api-keys'
    exit 1
  fi
  export OPENAI_API_KEY
fi
export HABITA_REALTIME_MODEL=gpt-realtime-2.1
export PORT=4174
exec node --env-file-if-exists=.env --input-type=module -e '
  import { createVoiceSecret } from "./features/host/realtime.js"
  import { once } from "node:events"
  try {
    await createVoiceSecret()
  } catch (error) {
    console.error(error.message, "Revisa la conexión, tu clave y el acceso a Realtime.")
    process.exit(1)
  }
  console.log("OpenAI emitió una credencial para GPT Realtime 2.1.")
  const { server } = await import("./server.js")
  if (!server.listening) await once(server,"listening")
  console.log("Abre http://127.0.0.1:4174/ventas.html y entra en una visita. Para salir pulsa Ctrl+C.")
'
