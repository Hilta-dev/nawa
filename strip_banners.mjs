import fs from 'fs'

const files = [
  'client/src/App.jsx',
  'client/src/pages/Stock.jsx',
  'client/src/pages/MicTest.jsx',
  'client/src/pages/Login.jsx',
  'client/src/pages/Dashboard.jsx',
  'client/src/components/ReceiptCard.jsx',
  'server/services/meta.js',
  'server/routes/transcribe.js',
]

// decorative characters used around banner text
const deco = '[\\s\\u2500-\\u257f=\\-*#~_]{2,}'

function clean(text) {
  let t = text.trim()
  t = t.replace(new RegExp('^' + deco), '').replace(new RegExp(deco + '$'), '')
  t = t.trim()
  return t
}

for (const f of files) {
  const raw = fs.readFileSync(f, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const endsWithEol = raw.endsWith('\n')
  const lines = raw.split(/\r?\n/)
  if (endsWithEol) lines.pop()
  const out = []
  let changed = 0

  for (const line of lines) {
    let m = line.match(/^(\s*)\/\/\s*(.*?)\s*$/)
    if (m) {
      const content = m[2]
      if (new RegExp('^[\\s\\u2500-\\u257f=*#~_]{2,}').test(content) ||
          new RegExp('[\\s\\u2500-\\u257f=*#~_]{4,}$').test(content) ||
          /[─━═│┃┌┐└┘├┤┬┴┼╔╗╚╝║]/.test(content)) {
        let c = clean(content)
        if (c) c = c.charAt(0).toUpperCase() + c.slice(1)
        if (c) { out.push(m[1] + '// ' + c); changed++ }
        else { changed++ } // drop decoration-only line
        continue
      }
      out.push(line)
      continue
    }
    m = line.match(/^(\s*)\{\/\*\s*(.*?)\s*\*\/\}\s*$/)
    if (m && /[─━═│┃┌┐└┘├┤┬┴┼╔╗╚╝║=*#~_]{2,}/.test(m[2])) {
      let c = clean(m[2])
      if (c) {
        c = c.charAt(0).toUpperCase() + c.slice(1)
        out.push(m[1] + '{/* ' + c + ' */}')
      }
      changed++
      continue
    }
    out.push(line)
  }

  if (changed) {
    fs.writeFileSync(f, out.join(eol) + (endsWithEol ? eol : ''))
    console.log(f, changed)
  }
}
