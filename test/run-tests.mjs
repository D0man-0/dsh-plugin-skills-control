import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

// ---------------------------------------------------------------------------
// Host tests
// ---------------------------------------------------------------------------
const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-control-test-'))
process.env.DSH_HOME = tempHome

const baseSkills = [
  { name: 'alpha', description: 'Alpha skill', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
  { name: 'beta', description: 'Beta skill', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
  { name: 'delta', description: 'Delta skill', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
  { name: 'gamma', description: 'Gamma skill', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
  { name: 'office-docx', description: 'Docs', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
  { name: 'spread', description: 'Sheets', invocation: { modelInvocable: true, userInvocable: true }, source: 'user-dsh', provider: 'filesystem' },
]

class MockSkills {
  async snapshot() {
    return { skills: baseSkills.map(skill => ({ ...skill, invocation: { ...skill.invocation } })), complete: true }
  }

  async list(options) {
    return (await this.snapshot(options)).skills
  }

  async get(name) {
    const skill = baseSkills.find(entry => entry.name === name)
    if (!skill) return undefined
    return { ...skill, invocation: { ...skill.invocation }, content: `body of ${name}` }
  }
}
const rawSkills = new MockSkills()

const hostRoutes = []
const hostDisposers = []
const hostCtx = {
  logger: { warn: (...args) => console.log('[host warn]', ...args) },
  skills: rawSkills,
  connection: {
    fetch: {
      register(route) {
        hostRoutes.push(route)
        return () => {
          const at = hostRoutes.indexOf(route)
          if (at >= 0) hostRoutes.splice(at, 1)
        }
      },
    },
  },
  effect(fn) {
    const disposer = fn()
    if (typeof disposer === 'function') hostDisposers.push(disposer)
    return disposer
  },
}

const host = await import(new URL('../index.js', import.meta.url))
host.apply(hostCtx)

const stateRoute = hostRoutes.find(route => route.path === '/api/skills-control/state')
const mutateRoute = hostRoutes.find(route => route.path === '/api/skills-control/mutate')
assert.ok(stateRoute, 'state route registered')
assert.ok(mutateRoute, 'mutate route registered')

async function mutate(body) {
  const response = await mutateRoute.fetch(new Request('http://local/api/skills-control/mutate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  const data = await response.json()
  assert.equal(response.status, 200, JSON.stringify(data))
  return data
}
async function readState() {
  const response = await stateRoute.fetch(new Request('http://local/api/skills-control/state'))
  return response.json()
}

let state = await mutate({ op: 'createPack', name: 'Office' })
assert.equal(state.packs.length, 1)
assert.equal(state.packs[0].id, 'office')
assert.equal(state.packs[0].name, 'Office')

state = await mutate({ op: 'assignSkill', skill: 'office-docx', id: 'office' })
state = await mutate({ op: 'assignSkill', skill: 'spread', id: 'office' })
assert.deepEqual(state.packs[0].skills, ['office-docx', 'spread'])

state = await mutate({ op: 'createPack', name: 'Tools' })
const toolsId = state.packs.find(pack => pack.name === 'Tools').id
state = await mutate({ op: 'assignSkill', skill: 'alpha', id: toolsId })
state = await mutate({ op: 'pinPack', id: 'office', pinned: true })
state = await mutate({ op: 'pinSkill', skill: 'beta', pinned: true })
state = await mutate({ op: 'hideSkill', skill: 'gamma', hidden: true })
assert.equal(state.packs.find(pack => pack.id === 'office').pinned, true)
assert.deepEqual(state.pinnedSkills, ['beta'])
assert.deepEqual(state.hiddenSkills, ['gamma'])

// A skill is assigned to at most one pack.
state = await mutate({ op: 'assignSkill', skill: 'office-docx', id: toolsId })
assert.deepEqual(state.packs.find(pack => pack.id === 'office').skills, ['spread'])
assert.deepEqual(state.packs.find(pack => pack.id === toolsId).skills, ['alpha', 'office-docx'])
state = await mutate({ op: 'assignSkill', skill: 'office-docx', id: 'office' })
state = await mutate({ op: 'assignSkill', skill: 'alpha', id: toolsId })
assert.deepEqual(state.packs.find(pack => pack.id === 'office').skills, ['spread', 'office-docx'])
assert.deepEqual(state.packs.find(pack => pack.id === toolsId).skills, ['alpha'])

// Hidden skills lose modelInvocable everywhere, keep userInvocable.
const snapshot = await rawSkills.snapshot()
const hiddenGamma = snapshot.skills.find(skill => skill.name === 'gamma')
assert.equal(hiddenGamma.invocation.modelInvocable, false)
assert.equal(hiddenGamma.invocation.userInvocable, true)
const visibleAlpha = snapshot.skills.find(skill => skill.name === 'alpha')
assert.equal(visibleAlpha.invocation.modelInvocable, true)
const list = await rawSkills.list()
assert.equal(list.find(skill => skill.name === 'gamma').invocation.modelInvocable, false)
const loaded = await rawSkills.get('gamma')
assert.equal(loaded.invocation.modelInvocable, false)
assert.equal(loaded.invocation.userInvocable, true)
assert.equal(loaded.content, 'body of gamma')

// Unhide restores model visibility.
await mutate({ op: 'hideSkill', skill: 'gamma', hidden: false })
assert.equal((await rawSkills.get('gamma')).invocation.modelInvocable, true)

// State is persisted and reloaded.
const persisted = JSON.parse(fs.readFileSync(path.join(tempHome, 'skills-control', 'state.json'), 'utf8'))
assert.equal(persisted.packs.length, 2)
assert.deepEqual(persisted.hiddenSkills, [])

// Invalid operations fail cleanly.
const bad = await mutateRoute.fetch(new Request('http://local/api/skills-control/mutate', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ op: 'assignSkill', skill: 'NOT VALID', id: 'office' }),
}))
assert.equal(bad.status, 400)

// Dispose restores the registry methods.
for (const dispose of hostDisposers.reverse()) dispose()
assert.equal(Object.hasOwn(rawSkills, 'snapshot'), false, 'snapshot wrapper removed')
assert.equal(Object.hasOwn(rawSkills, 'list'), false, 'list wrapper removed')
assert.equal(Object.hasOwn(rawSkills, 'get'), false, 'get wrapper removed')
assert.equal((await rawSkills.get('gamma')).invocation.modelInvocable, true)

// ---------------------------------------------------------------------------
// Client tests
// ---------------------------------------------------------------------------
const clientCode = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
let factory = null
new Function('window', clientCode)({
  __ModuleLoader__: {
    load(entry) {
      factory = entry.factory
    },
  },
})
assert.equal(typeof factory, 'function')

const fakeReact = {
  createElement: (...args) => args,
  useCallback: fn => fn,
  useEffect: () => {},
  useRef: value => ({ current: value }),
  useState: initial => [initial, () => {}],
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
}
const plugin = factory(name => {
  if (name === 'react') return fakeReact
  throw new Error(`unexpected module: ${name}`)
})

const clientState = {
  version: 1,
  packs: [
    { id: 'office', name: 'Office', skills: ['office-docx', 'spread'], pinned: true },
    { id: 'tools', name: 'Tools', skills: ['alpha'], pinned: false },
  ],
  pinnedSkills: ['beta', 'gamma'],
  hiddenSkills: ['gamma'],
}
globalThis.fetch = async (url) => {
  if (String(url).includes('api/skills-control/state')) return Response.json(clientState)
  throw new Error(`unexpected fetch: ${url}`)
}
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ set textContent(_value) {}, remove() {} }),
  head: { appendChild() {} },
  addEventListener: () => {},
  removeEventListener: () => {},
}

function createClientCtx(initialSources = []) {
  const live = { sources: [...initialSources], controllers: new Map() }
  const raw = {
    live,
    registerSource(src) {
      live.sources.push(src)
      return () => {
        const at = live.sources.indexOf(src)
        if (at >= 0) live.sources.splice(at, 1)
      }
    },
  }
  const registeredSlots = []
  const clientDisposers = []
  const ctx = {
    inputTriggers: raw,
    sessions: { binding: () => undefined, using: () => { throw new Error('unused') } },
    remote: { skills: { list: async () => ({ ok: true, value: { skills: [] } }) } },
    locale: {
      register: () => () => {},
      bind: () => (key, params) => (params && params.count !== undefined ? `${key}(${params.count})` : key),
    },
    slots: {
      inject(_owner, callback) {
        return callback()
      },
      register(spec, component) {
        registeredSlots.push({ spec, component })
        return () => {}
      },
    },
    inject(_deps, callback) {
      const scoped = {
        commandUi: { register: () => () => {} },
        effect(fn) {
          const disposer = fn()
          if (typeof disposer === 'function') clientDisposers.push(disposer)
          return disposer
        },
      }
      callback(scoped)
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') clientDisposers.push(disposer)
      return disposer
    },
  }
  return { ctx, raw, registeredSlots, clientDisposers }
}

function createSkillSource() {
  return {
    trigger: '/',
    name: 'skill',
    async candidates(_session, req) {
      return baseSkills.map(skill => ({ name: skill.name, description: skill.description }))
        .filter(candidate => req.query === '' || candidate.name.includes(req.query))
    },
    onPick(pick) {
      return { text: `/${pick.candidate.name} ` }
    },
  }
}

const signal = new AbortController().signal

// Existing source is decorated at apply time.
{
  const source = createSkillSource()
  const { ctx, raw, registeredSlots, clientDisposers } = createClientCtx([source])
  plugin.apply(ctx)
  assert.ok(registeredSlots.some(entry => entry.spec.name === 'conversation.input.left'))
  assert.ok(registeredSlots.some(entry => entry.spec.name === 'shell.overlay'))
  assert.equal(source.__skillsControlDecorated, true)

  const rows = await source.candidates({ sessionId: 's1' }, { query: '', signal })
  const names = rows.map(row => row.name)
  assert.deepEqual(names, ['office/', 'beta', 'tools/', 'delta', '~hidden/'])
  assert.deepEqual(rows.map(row => row.section), [
    'section.pinnedPacks',
    'section.pinnedSkills',
    'section.packs',
    'section.skills',
    'section.hidden',
  ])

  const packRow = rows.find(row => row.name === 'office/')
  assert.equal(JSON.parse(packRow.value).mention, '/office/')
  assert.equal(packRow.drill, true)
  assert.equal(packRow.icon, 'folder')

  // Drill-down into a pack shows its members in pack order.
  const packRows = await source.candidates({ sessionId: 's1' }, { query: 'office/', signal })
  assert.deepEqual(packRows.map(row => row.name), ['office-docx', 'spread'])
  const filteredPackRows = await source.candidates({ sessionId: 's1' }, { query: 'office/doc', signal })
  assert.deepEqual(filteredPackRows.map(row => row.name), ['office-docx'])

  // Typing searches skills inside packs and hidden skills directly.
  const alphaRows = await source.candidates({ sessionId: 's1' }, { query: 'alpha', signal })
  assert.ok(alphaRows.some(row => row.name === 'alpha' && row.section === 'section.skills'))
  const gammaRows = await source.candidates({ sessionId: 's1' }, { query: 'gamma', signal })
  assert.ok(gammaRows.some(row => row.name === 'gamma' && row.section === 'section.hidden'))
  assert.ok(!gammaRows.some(row => row.name === 'gamma' && row.section === 'section.pinnedSkills'))

  // Hidden pack scope.
  const hiddenRows = await source.candidates({ sessionId: 's1' }, { query: '~hidden/', signal })
  assert.deepEqual(hiddenRows.map(row => row.name), ['gamma'])

  // Header crumbs.
  const crumbs = source.header({ sessionId: 's1' }, { query: 'office/', drilled: true })
  assert.equal(crumbs.length, 2)
  assert.equal(crumbs[0].label, 'crumb.root')
  assert.equal(crumbs[1].label, 'Office')
  assert.equal(crumbs[1].current, true)
  assert.equal(source.header({ sessionId: 's1' }, { query: '', drilled: false }), undefined)

  // Picks.
  assert.deepEqual(source.onPick({ candidate: packRow, action: 'pick' }), { text: '/office/' })
  assert.deepEqual(source.onPick({ candidate: packRow, action: 'drill' }), { text: '/office/' })
  assert.deepEqual(source.onPick({ candidate: { name: 'Office', value: crumbs[0].value }, action: 'drill' }), { text: '/' })
  const skillRow = packRows[0]
  assert.deepEqual(source.onPick({ candidate: skillRow, action: 'pick' }), { text: '/office-docx ' })

  // Disposal restores the source object.
  for (const dispose of clientDisposers.reverse()) dispose()
  assert.equal(Object.hasOwn(source, '__skillsControlDecorated'), false)
  assert.equal(source.header, undefined)
  assert.deepEqual(await source.candidates({ sessionId: 's1' }, { query: '', signal }), baseSkills.map(skill => ({ name: skill.name, description: skill.description })))
}

// A source registered after the plugin applies is decorated through the wrapped registration.
{
  const { ctx, raw } = createClientCtx([])
  plugin.apply(ctx)
  const late = createSkillSource()
  raw.registerSource(late)
  assert.equal(late.__skillsControlDecorated, true)
  const rows = await late.candidates({ sessionId: 's1' }, { query: '', signal })
  assert.ok(rows.some(row => row.name === 'office/'))
}

console.log('all tests passed')
