// Prisma client singleton with database self-check.
//
// WHY THIS EXISTS
// The deployment environment (sandbox / CI) can carry a stale global
// DATABASE_URL env var that points at an EMPTY database (no users, no
// tables). Because a real environment variable always wins over the .env
// file, the app would silently boot against an empty DB and every login
// would fail with 401 "Invalid email or password".
//
// WHAT THIS DOES
// 1. Resolve candidate SQLite database URLs, in priority order:
//      a) DATABASE_URL from the project .env file (parsed directly,
//         immune to stale global env vars)
//      b) the global process.env.DATABASE_URL (if it was set from outside)
//      c) the well-known populated location <project>/db/custom.db
// 2. Probe each candidate: the file must exist and contain a non-empty
//    `User` table (i.e. a populated, migrated database).
// 3. Pick the first candidate that passes and point Prisma at it.
//    If none pass, start anyway with the .env URL but log a loud warning —
//    auth will report a 503 "database unavailable" instead of a misleading
//    401.
//
// This module runs once per process (Node module cache) before any query.

import { PrismaClient } from '@prisma/client'
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

type Candidate = { label: string; file: string; url: string }

/** Strip `file:` prefix and any query string from a Prisma SQLite URL. */
function sqliteFilePath(url: string): string {
  let p = url.trim()
  if (p.startsWith('file:')) p = p.slice(5)
  const q = p.indexOf('?')
  if (q !== -1) p = p.slice(0, q)
  // Prisma resolves relative SQLite paths against the schema directory.
  return resolve(process.cwd(), p)
}

/** Parse the project .env file for DATABASE_URL (ignoring comments). */
function envFileUrl(): string | null {
  try {
    const envPath = join(process.cwd(), '.env')
    if (!existsSync(envPath)) return null
    const text = readFileSync(envPath, 'utf8')
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*DATABASE_URL\s*=\s*"?([^"\n\r]+)"?\s*$/)
      if (m && m[1].trim()) return m[1].trim()
    }
  } catch {
    // unreadable .env — ignore
  }
  return null
}

/** Probe a SQLite file: does it exist and contain at least one User row?
 *
 * Runs the check in a short-lived `node -e` subprocess because `node:sqlite`
 * cannot be bundled into the Next.js server build (the bundler rewrites
 * `require()` and breaks the builtin). The subprocess always runs the real
 * Node runtime, where node:sqlite is guaranteed to exist on Node >= 22.
 */
function isPopulatedDb(file: string): boolean {
  try {
    if (!existsSync(file)) return false
    // Fast pre-filter: SQLite files start with the magic header string.
    const fd = readFileSync(file)
    if (fd.length < 16 || fd.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') {
      return false
    }
    const script =
      `const {DatabaseSync}=require('node:sqlite');` +
      `try{const d=new DatabaseSync(${JSON.stringify(file)},{readOnly:true});` +
      `const r=d.prepare('SELECT COUNT(*) AS c FROM "User"').get();` +
      `console.log('COUNT:'+r.c);}catch(e){console.log('COUNT:err');}`
    const res = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      timeout: 10_000,
    })
    const m = /COUNT:(\d+)/.exec(res.stdout ?? '')
    return m ? Number(m[1]) > 0 : false
  } catch {
    return false
  }
}

function resolveDatabaseUrl(): { url: string; source: string; healthy: boolean } {
  const projectDb = join(process.cwd(), 'db', 'custom.db')
  const candidates: Candidate[] = []

  const envFile = envFileUrl()
  if (envFile) {
    candidates.push({ label: '.env DATABASE_URL', file: sqliteFilePath(envFile), url: envFile })
  }
  const globalUrl = process.env.DATABASE_URL
  if (globalUrl && globalUrl !== envFile) {
    candidates.push({ label: 'global DATABASE_URL', file: sqliteFilePath(globalUrl), url: globalUrl })
  }
  candidates.push({ label: 'default project db', file: projectDb, url: `file:${projectDb}` })

  for (const c of candidates) {
    if (isPopulatedDb(c.file)) {
      console.log(`[db] Using populated database (${c.label}): ${c.file}`)
      return { url: c.url, source: c.label, healthy: true }
    }
    console.warn(`[db] Candidate database not populated, skipping (${c.label}): ${c.file}`)
  }
  // Nothing healthy — fall back to the .env (or first) candidate and let
  // callers surface a clean 503 instead of corrupting the wrong file.
  const fallback = candidates[0]
  console.error(
    `[db] WARNING: no candidate database contains user accounts. ` +
      `Auth will respond 503 until the database is populated. Falling back to: ${fallback?.file}`,
  )
  return { url: fallback?.url ?? `file:${projectDb}`, source: 'fallback', healthy: false }
}

// IMPORTANT: assign before creating the PrismaClient so the engine picks
// up the validated URL (a real env var would otherwise win over .env).
const resolved = resolveDatabaseUrl()
process.env.DATABASE_URL = resolved.url

/** True when the selected database file is populated and usable. */
export const databaseHealthy: boolean = resolved.healthy

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  __dbResolvedUrl?: string
}

// In dev the module is re-evaluated on hot reload; keep the first decision.
if (globalForPrisma.__dbResolvedUrl && globalForPrisma.prisma) {
  process.env.DATABASE_URL = globalForPrisma.__dbResolvedUrl
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error', 'warn'],
    datasources: { db: { url: process.env.DATABASE_URL } },
  })

globalForPrisma.__dbResolvedUrl = process.env.DATABASE_URL
globalForPrisma.prisma = db

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
