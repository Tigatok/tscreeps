import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads'
import { createRequire } from 'node:module'
import path from 'node:path'
import { existsSync } from 'node:fs'

// Use the project's own TypeScript version. Keep compilation off the dashboard
// thread so large projects don't block stepping or distort the tick chart.
export function watchTypes(entry, report) {
  let dir = path.dirname(entry)
  let config
  while (true) {
    const file = path.join(dir, 'tsconfig.json')
    if (existsSync(file)) {
      config = file
      break
    }
    if (path.dirname(dir) === dir) break
    dir = path.dirname(dir)
  }
  if (!config) {
    report({
      status: 'unavailable',
      message: 'No tsconfig.json found for this entry.',
    })
    return
  }
  let compiler
  try {
    compiler = createRequire(config).resolve('typescript')
  } catch {
    report({
      status: 'unavailable',
      message: 'Install TypeScript in the bot project for live diagnostics.',
    })
    return
  }
  report({ status: 'checking' })
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { config, compiler },
  })
  worker.on('message', report)
  worker.on('error', (error) =>
    report({ status: 'unavailable', message: error.message }),
  )
  return worker
}

if (!isMainThread && workerData?.compiler && workerData?.config) {
  const { compiler, config } = workerData
  const ts = createRequire(config)(compiler)
  const send = (value) => parentPort.postMessage(value)
  function format(d) {
    let prefix = ''
    if (d.file && d.start != null) {
      const pos = d.file.getLineAndCharacterOfPosition(d.start)
      prefix =
        path.relative(process.cwd(), d.file.fileName).replaceAll('\\', '/') +
        ':' +
        (pos.line + 1) +
        ':' +
        (pos.character + 1) +
        ' '
    }
    return (
      prefix +
      'TS' +
      d.code +
      ' ' +
      ts.flattenDiagnosticMessageText(d.messageText, '\n')
    ).slice(0, 2000)
  }
  const host = ts.createWatchCompilerHost(
    config,
    { noEmit: true },
    ts.sys,
    ts.createSemanticDiagnosticsBuilderProgram,
    (d) => send({ status: 'error', count: 1, message: format(d) }),
    (d) => {
      if (d.code === 6031 || d.code === 6032) send({ status: 'checking' })
    },
  )
  host.afterProgramCreate = (builder) => {
    const errors = ts
      .getPreEmitDiagnostics(builder.getProgram())
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
    send({
      status: errors.length ? 'error' : 'ok',
      count: errors.length,
      message: errors.slice(0, 20).map(format).join('\n'),
    })
  }
  ts.createWatchProgram(host)
}
