import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

// Prefiere la selección explícita del equipo. En Mac también se puede usar
// una copia local de Chrome for Testing, incluso si no se instaló Edge.
function findChrome() {
  if (process.platform !== 'darwin') return
  const folder = join(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(folder)) return
  const builds = readdirSync(folder).filter(file => /^chromium-\d+$/.test(file)).sort().reverse()
  for (const build of builds) {
    const path = join(folder, build, 'chrome-mac-' + process.arch,
      'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
    if (existsSync(path)) return path
  }
}

export function launchBrowser(headless=false,args=[]) {
  const executablePath = process.env.BROWSER_PATH || (!process.env.BROWSER && findChrome())
  const source = executablePath ? { executablePath } : { channel: process.env.BROWSER || (process.platform==='win32' ? 'msedge':'chrome') }
  return chromium.launch({ ...source, headless, args })
}
