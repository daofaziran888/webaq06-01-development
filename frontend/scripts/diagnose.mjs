import { readFile } from 'node:fs/promises'
import { SourceMap } from 'node:module'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../.release/', import.meta.url))
const [release, asset, lineArg, columnArg] = process.argv.slice(2)
const line = Number(lineArg)
const column = Number(columnArg)
if (!release || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(release) || !asset || !/^assets\/[\w.-]+\.js$/.test(asset)) {
  throw new Error('提供发布编号、该次构建的 assets 下脚本名称及从 1 开始的行列。')
}
if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line < 1 || column < 1) {
  throw new Error('行列应为从 1 开始的整数。')
}
const directory = join(root, release, 'diagnostics')
const inventory = JSON.parse(await readFile(join(directory, 'inventory.json'), 'utf8'))
const path = `${asset}.map`
const item = inventory.files.find(file => file.name === path && file.audience === 'diagnostics')
if (inventory.release !== release || !item) throw new Error('该发布编号没有对应的诊断映射。')
const bytes = await readFile(join(directory, path))
const sha256 = createHash('sha256').update(bytes).digest('hex')
if (item.sha256 !== sha256) throw new Error('诊断映射与本次发布记录不一致。')
const entry = new SourceMap(JSON.parse(bytes.toString('utf8'))).findEntry(line - 1, column - 1)
if (!entry.originalSource || entry.generatedLine !== line - 1) throw new Error('该位置没有对应源码。')
console.log(JSON.stringify({ release, asset, source: entry.originalSource, line: entry.originalLine + 1, column: entry.originalColumn + 1 }))
