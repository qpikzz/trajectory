import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join, relative, resolve } from 'node:path'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const root = resolve(scriptDirectory, '../src')
const tokenFile = resolve(root, 'styles/tokens.css')

const extensions = new Set(['.ts', '.tsx', '.css'])
const findings = []

const hexPattern = /#[0-9a-f]{3,8}\b/gi
const arbitraryTailwindPattern = /[-:][a-z][a-z0-9:_-]*-\[[^\]\n]+\]/gi

function scanFile(path) {
  if (path === tokenFile || !extensions.has(extname(path))) {
    return
  }

  const source = readFileSync(path, 'utf8')
  const lines = source.split(/\r?\n/)
  const relativePath = relative(process.cwd(), path)

  lines.forEach((line, index) => {
    const lineNumber = index + 1
    const hex = line.match(hexPattern)
    if (hex) {
      findings.push(`${relativePath}:${lineNumber}: hex color ${hex.join(', ')}`)
    }

    if (extname(path) !== '.css') {
      const arbitrary = line.match(arbitraryTailwindPattern)
      if (arbitrary) {
        findings.push(
          `${relativePath}:${lineNumber}: arbitrary Tailwind value ${arbitrary.join(', ')}`,
        )
      }
    }
  })
}

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    const stats = statSync(path)
    if (stats.isDirectory()) {
      walk(path)
    } else {
      scanFile(path)
    }
  }
}

walk(root)

if (findings.length > 0) {
  console.error('Token check failed:')
  for (const finding of findings) {
    console.error(`- ${finding}`)
  }
  process.exit(1)
}

console.log('Token check passed: no hex colors or arbitrary Tailwind values outside tokens.css.')
