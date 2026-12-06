// Uses a temporary database; Express and bcrypt are mocked, not HTTP integration.
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = fileURLToPath(new URL('../', import.meta.url)),
  tmp = mkdtempSync(join(tmpdir(), 'gifto-regression-'))
try {
  mkdirSync(join(tmp, 'server'))
  writeFileSync(join(tmp, 'package.json'), '{"type":"module"}')
  // Настоящие пакеты (например, @anthropic-ai/sdk для elf.js) берутся из node_modules проекта
  symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'), 'junction')
  for (const f of [
    'db.js',
    'lib.js',
    'spec.js',
    'scheduler.js',
    'elf.js',
    'demo.js',
    'telegram.js',
    'events.js',
    'support.js',
    'identity.js',
    'mail.js',
    'tg-notify.js',
    'elf-recipient.js',
  ])
    copyFileSync(join(root, 'server', f), join(tmp, 'server', f))
  copyFileSync(join(root, 'tests/fake-express.mjs'), join(tmp, 'server/fake-express.js'))
  writeFileSync(
    join(tmp, 'server/index.js'),
    readFileSync(join(root, 'server/index.js'), 'utf8')
      .replace("import express from 'express'", "import express from './fake-express.js'")
      .replace("import bcrypt from 'bcryptjs'", 'const bcrypt={hashSync:x=>x,compareSync:(x,y)=>x===y}'),
  )
  copyFileSync(join(root, 'tests/cases.mjs'), join(tmp, 'cases.mjs'))
  const r = spawnSync(process.execPath, [join(tmp, 'cases.mjs')], {
    cwd: tmp,
    stdio: 'inherit',
    env: { ...process.env, EMAIL_MX_CHECK: '0', TG_NOTIFY_DELAY_MS: '600000' },
  })
  process.exitCode = r.status ?? 1
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
