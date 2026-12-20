#!/bin/zsh -f
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=4173
url="http://127.0.0.1:$PORT/"
ready() {
  curl -fsS --max-time 2 "$url" 2>/dev/null | grep -q 'HABITA · Personalización 3D para inmobiliarias'
}
if ready; then
  open "$url"
  exit 0
fi
(
  for attempt in {1..50}; do
    if ready; then open "$url"; exit 0; fi
    sleep 0.2
  done
  print "No se pudo abrir HABITA. Revisa el servidor en esta ventana."
) &
exec node --env-file-if-exists=.env server.js
