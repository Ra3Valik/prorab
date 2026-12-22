import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspect, isThin, originUrl } from '../src/main/inspect.ts'
import { emptyStore, loadStore, saveStore } from '../src/main/store.ts'
import { normalizeUrl } from '../src/shared/url.ts'

const temp = () => mkdtempSync(join(tmpdir(), 'prorab-'))
const origin = (url: string) => originUrl(`[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = x\n`)

test('адреса', () => {
  assert.equal(normalizeUrl(' localhost:3000 '), 'http://localhost:3000/')
  assert.equal(normalizeUrl('stage.example.com'), 'https://stage.example.com/')
  assert.equal(normalizeUrl(''), '')
  assert.equal(normalizeUrl('file:///c:/windows'), null)
  assert.equal(normalizeUrl('javascript:alert(1)'), null)
})

test('origin не раскрывает токен', () => {
  assert.equal(origin('https://user:secret@github.com/a/b.git'), 'https://github.com/a/b')
  assert.equal(origin('git@gitlab.example.com:group/sub/app.git'), 'https://gitlab.example.com/group/sub/app')
  assert.equal(origin('ssh://git@git.example.com:2222/a/b.git'), 'https://git.example.com/a/b')
  assert.equal(origin('C:/repos/a'), null)
  assert.equal(originUrl(''), null)
})

test('короткий README', () => {
  assert.equal(isThin('# Проект\n\n![x](https://example.com/very/long.png)'), true)
  assert.equal(isThin('Полезное описание проекта. '.repeat(20)), false)
})

test('осмотр папки', async () => {
  const dir = temp()
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/feature/x\n')
  writeFileSync(join(dir, 'package.json'), '{"description":"Бот","dependencies":{"grammy":"1"}}')
  writeFileSync(join(dir, 'readme.md'), '# Бот')
  const result = await inspect(dir)
  assert.equal(result.branch, 'feature/x')
  assert.deepEqual(result.stack, ['Node.js'])
  assert.deepEqual(result.tags, ['бот'])
  assert.equal(result.readme?.file, 'readme.md')
  assert.equal((await inspect(join(dir, 'нет'))).exists, false)
})

test('хранилище: запись, чтение, повреждённый файл', () => {
  const dir = temp()
  const file = join(dir, 'prorab.json')
  const store = emptyStore()
  assert.deepEqual(loadStore(file).store, store)
  store.folders.push({ id: 'x', name: 'Учёба', color: '#E05561' })
  saveStore(file, store)
  assert.deepEqual(loadStore(file).store, store)
  assert.throws(() => saveStore(file, { version: 1, folders: [] }))
  writeFileSync(file, '{оборвано')
  assert.ok(loadStore(file).backup)
  assert.ok(readdirSync(dir).some((f) => f.includes('.broken-')))
})
