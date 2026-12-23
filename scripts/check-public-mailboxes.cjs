// Check the index so local pre-commit checks and CI examine the same files.
// Never print matched text, Git output or untrusted filenames.
const { spawnSync } = require('node:child_process')
const path = require('node:path')

const publicContacts = new Set(['info@qarevohealth.com', 'support@qarevohealth.com'])
const reserved = /(?:^|\.)(?:test|invalid|example|localhost|example\.(?:org|net|com))$/i
const mailbox = /(?<![\p{L}\p{N}_.%+!-])[\p{L}\p{N}_.%+!-]+@((?:[\p{L}\p{N}-]+\.)+[\p{L}][\p{L}\p{N}-]+)/gu

function hasPrivateMailbox(text) {
  for (const [address, domain] of text.matchAll(mailbox)) {
    if (!reserved.test(domain) && !publicContacts.has(address.toLowerCase())) return true
  }
  return false
}

function checkIndex(files, rows) {
  const findings = []
  for (const file of files.split('\0')) {
    if (hasPrivateMailbox(file)) findings.push('[redacted path]')
  }
  // git grep -n -z separates the path and line number with NULs. Paths
  // can themselves contain newlines. Refuse incomplete or unknown records.
  const record = /([^\0]+)\0(\d+)\0([^\n]*)\n/y
  while (record.lastIndex < rows.length) {
    const match = record.exec(rows)
    if (!match) throw new Error('Unexpected Git search output')
    const [, file, line, content] = match
    if (hasPrivateMailbox(content)) {
      const location = /^[\w./-]+$/.test(file) ? file : '[redacted path]'
      findings.push(location + ':' + line)
    }
  }
  return findings
}

function git(args) {
  const result = spawnSync('git', args, {
    cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })
  if (args[0] === 'grep' && result.status === 1 && !result.stdout && !result.stderr) return ''
  if (result.error || result.status !== 0) throw new Error('Cannot read Git index')
  return result.stdout
}

if (require.main === module) {
  try {
    const files = git(['ls-files', '--cached', '-z'])
    const rows = git(['grep', '--cached', '-I', '-n', '-z', '--no-column', '--no-color', '--no-textconv', '-e', '@', '--'])
    const findings = checkIndex(files, rows)
    if (findings.length) {
      console.error('Review mailboxes before publishing. Use synthetic addresses at example.test for fixtures.')
      for (const location of findings) console.error('  ' + location)
      process.exitCode = 1
    } else {
      console.log('Public mailbox check passed.')
    }
  } catch {
    console.error('Public mailbox check could not read the staged snapshot. Check the Git checkout.')
    process.exitCode = 2
  }
}

module.exports = { hasPrivateMailbox, checkIndex }
