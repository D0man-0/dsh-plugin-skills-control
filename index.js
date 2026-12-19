/**
 * Skill control, Host half.
 *
 * Owns the durable organization state of skills (packs, pinned skills, skills
 * hidden from the agent), serves it to the Web client over exact Fetch routes,
 * and overlays the SkillRegistry read boundary so hidden skills keep
 * `userInvocable` but lose `modelInvocable` for every consumer (the model
 * catalog, the `skill` tool, and the session skill RPC).
 *
 * State lives outside session history in `$DSH_HOME/skills-control/state.json`;
 * skill files and SKILL.md frontmatter are never modified.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Stable Cordis plugin name. */
export const name = 'skills-control'

/** Required Host services: the skill registry to overlay and the Web connection routes. */
export const inject = ['skills', 'connection']

const STATE_VERSION = 1
const STATE_PATH = '/api/skills-control/state'
const MUTATE_PATH = '/api/skills-control/mutate'

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PACK_ID = /^[a-z0-9][a-z0-9-]*$/
const MAX_PACK_NAME = 80
const MAX_PACKS = 500
const MAX_SKILLS = 5000
const CORDIS_ORIGINAL = Symbol.for('cordis.original')
const REGISTRY_MARK = Symbol.for('dsh.skills-control.registry-overlay')

/** Absolute state file path, overridable with the row's `stateFile` config. */
function stateFile(config) {
  if (typeof config?.stateFile === 'string' && config.stateFile.trim() !== '') {
    return path.resolve(config.stateFile)
  }
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'skills-control', 'state.json')
}

/** Empty organization state. */
function emptyState() {
  return { version: STATE_VERSION, packs: [], pinnedSkills: [], hiddenSkills: [] }
}

/** Unique valid skill names from an arbitrary value, capped. */
function uniqueSkillNames(value) {
  const names = []
  const seen = new Set()
  if (!Array.isArray(value)) return names
  for (const item of value) {
    if (typeof item !== 'string' || !SKILL_NAME.test(item) || seen.has(item)) continue
    seen.add(item)
    names.push(item)
    if (names.length >= MAX_SKILLS) break
  }
  return names
}

/** Turn arbitrary text into a pack id that is safe inside the /pack/ token. */
function slugify(text) {
  const slug = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return PACK_ID.test(slug) ? slug : ''
}

/** First unused pack id derived from a display name. */
function nextPackId(displayName, used) {
  const base = slugify(displayName) || 'pack'
  if (!used.has(base)) return base
  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${base}-${index}`
    if (!used.has(candidate)) return candidate
  }
  return `pack-${Date.now().toString(36)}`
}

/** Normalize a persisted or client-supplied state into the canonical shape. */
function normalizeState(raw) {
  const state = emptyState()
  if (!raw || typeof raw !== 'object') return state
  const usedIds = new Set()
  if (Array.isArray(raw.packs)) {
    for (const entry of raw.packs) {
      if (state.packs.length >= MAX_PACKS) break
      if (!entry || typeof entry !== 'object') continue
      const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, MAX_PACK_NAME) : ''
      let id = typeof entry.id === 'string' && PACK_ID.test(entry.id) ? entry.id : ''
      if (id === '' || usedIds.has(id)) id = nextPackId(name || 'pack', usedIds)
      usedIds.add(id)
      state.packs.push({
        id,
        name: name || id,
        skills: uniqueSkillNames(entry.skills),
        pinned: entry.pinned === true,
      })
    }
  }
  state.pinnedSkills = uniqueSkillNames(raw.pinnedSkills)
  state.hiddenSkills = uniqueSkillNames(raw.hiddenSkills)
  return state
}

/** JSON response without caching. */
function json(value, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

/**
 * Clone one skill summary/definition with `modelInvocable` turned off when its
 * name is hidden. Other invocation fields and all payload fields are preserved.
 * @param {object} skill - summary or definition returned by the registry.
 * @param {Set<string>} hidden - hidden skill names.
 * @returns {object} the original value when unchanged, else a transformed copy.
 */
function hideSkill(skill, hidden) {
  if (!skill || typeof skill !== 'object' || !hidden.has(skill.name)) return skill
  const invocation = skill.invocation
  if (!invocation || invocation.modelInvocable === false) return skill
  return { ...skill, invocation: { ...invocation, modelInvocable: false } }
}

/**
 * Read-time overlay on the SkillRegistry. It wraps `snapshot`, `list`, and
 * `get` on the raw service instance (consumers see that instance through
 * Cordis proxies), so every model-facing read observes the current hidden set.
 * @param {object} ctx - Host plugin context.
 * @param {() => Set<string>} getHidden - current hidden skill names.
 * @returns {() => void} cleanup restoring the original methods.
 */
function installRegistryOverlay(ctx, getHidden) {
  const service = ctx.skills
  const raw = (service && service[CORDIS_ORIGINAL]) || service
  if (!raw || typeof raw !== 'object') {
    ctx.logger?.warn?.('skills-control: skill registry is unavailable; hiding from the agent is disabled')
    return () => {}
  }

  // A previous instance of this plugin (hot reload) may have left its overlay
  // on the same registry; remove that first so wrappers do not stack.
  if (typeof raw[REGISTRY_MARK] === 'function') {
    try {
      raw[REGISTRY_MARK]()
    } catch (error) {
      ctx.logger?.warn?.(`skills-control: stale registry overlay cleanup failed: ${String(error)}`)
    }
  }

  const saved = new Map()
  const originals = {}
  for (const method of ['snapshot', 'list', 'get']) {
    const current = raw[method]
    if (typeof current !== 'function') continue
    saved.set(method, {
      own: Object.hasOwn(raw, method),
      descriptor: Object.getOwnPropertyDescriptor(raw, method),
      fn: current,
    })
    originals[method] = current
  }
  if (saved.size === 0) {
    ctx.logger?.warn?.('skills-control: skill registry exposes no readable methods; hiding from the agent is disabled')
    return () => {}
  }

  // The wrappers close over the original functions and forward `this`, so
  // Cordis's context-tracking shadows inside the registry keep working.
  const wrappers = {
    async snapshot(options) {
      const result = await originals.snapshot.call(this, options)
      if (!result || !Array.isArray(result.skills)) return result
      const hidden = getHidden()
      if (hidden.size === 0) return result
      return { ...result, skills: result.skills.map(skill => hideSkill(skill, hidden)) }
    },
    async list(options) {
      const result = await originals.list.call(this, options)
      if (!Array.isArray(result)) return result
      const hidden = getHidden()
      if (hidden.size === 0) return result
      return result.map(skill => hideSkill(skill, hidden))
    },
    async get(skillName, options) {
      const result = await originals.get.call(this, skillName, options)
      if (!result) return result
      const hidden = getHidden()
      return hidden.has(result.name) ? hideSkill(result, hidden) : result
    },
  }

  for (const method of saved.keys()) {
    Object.defineProperty(raw, method, {
      configurable: true,
      writable: true,
      value: wrappers[method],
    })
  }

  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    for (const [method, entry] of saved) {
      // Another overlay stacked on top of us: leave our wrapper beneath it so
      // that overlay's saved original stays callable.
      if (raw[method] !== wrappers[method]) continue
      if (entry.own && entry.descriptor !== undefined) {
        Object.defineProperty(raw, method, entry.descriptor)
      } else {
        delete raw[method]
      }
    }
    if (raw[REGISTRY_MARK] === restore) delete raw[REGISTRY_MARK]
  }
  raw[REGISTRY_MARK] = restore
  return restore
}

/**
 * Mount the Host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ stateFile?: string }} [config] - row configuration.
 */
export function apply(ctx, config = {}) {
  const file = stateFile(config)

  let state = emptyState()
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    state = normalizeState(raw)
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      ctx.logger?.warn?.(`skills-control: cannot read state file ${file}: ${String(error)}`)
    }
  }
  let hidden = new Set(state.hiddenSkills)

  /** Persist the current state atomically; failures are logged, never fatal. */
  function persist() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const temporary = `${file}.tmp`
      fs.writeFileSync(temporary, JSON.stringify(state, null, 2), 'utf8')
      fs.renameSync(temporary, file)
    } catch (error) {
      ctx.logger?.warn?.(`skills-control: cannot persist state file ${file}: ${String(error)}`)
    }
  }

  /** Replace the in-memory state and persist it. */
  function commit(next) {
    state = normalizeState(next)
    hidden = new Set(state.hiddenSkills)
    persist()
    return state
  }

  /** Whether a value is a valid public skill name. */
  function requireSkill(value) {
    if (typeof value !== 'string' || !SKILL_NAME.test(value)) {
      throw new Error('invalid skill name')
    }
    return value
  }

  /** Whether a value is an existing pack id. */
  function requirePack(id) {
    const pack = state.packs.find(entry => entry.id === id)
    if (pack === undefined) throw new Error('unknown pack')
    return pack
  }

  /** Validate a pack display name. */
  function requirePackName(value) {
    if (typeof value !== 'string') throw new Error('pack name must be a string')
    const name = value.trim()
    if (name === '') throw new Error('pack name is empty')
    if (name.length > MAX_PACK_NAME) throw new Error(`pack name is longer than ${MAX_PACK_NAME} characters`)
    return name
  }

  /** Apply one client mutation, returning the resulting state. */
  function mutate(body) {
    const op = typeof body?.op === 'string' ? body.op : ''
    switch (op) {
      case 'createPack': {
        const name = requirePackName(body.name)
        if (state.packs.length >= MAX_PACKS) throw new Error('too many packs')
        const used = new Set(state.packs.map(pack => pack.id))
        const id = nextPackId(name, used)
        state = { ...state, packs: [...state.packs, { id, name, skills: [], pinned: false }] }
        return commit(state)
      }
      case 'renamePack': {
        const pack = requirePack(body.id)
        const name = requirePackName(body.name)
        state = { ...state, packs: state.packs.map(entry => entry === pack ? { ...entry, name } : entry) }
        return commit(state)
      }
      case 'deletePack': {
        const pack = requirePack(body.id)
        state = { ...state, packs: state.packs.filter(entry => entry !== pack) }
        return commit(state)
      }
      case 'assignSkill': {
        const skill = requireSkill(body.skill)
        const targetId = typeof body.id === 'string' && body.id !== '' ? body.id : null
        if (targetId !== null) requirePack(targetId)
        state = {
          ...state,
          packs: state.packs.map(pack => {
            const without = pack.skills.filter(name => name !== skill)
            if (pack.id !== targetId) return { ...pack, skills: without }
            return { ...pack, skills: [...without, skill] }
          }),
        }
        return commit(state)
      }
      case 'pinPack': {
        const pack = requirePack(body.id)
        const pinned = body.pinned === true
        state = { ...state, packs: state.packs.map(entry => entry === pack ? { ...entry, pinned } : entry) }
        return commit(state)
      }
      case 'pinSkill': {
        const skill = requireSkill(body.skill)
        const pinned = body.pinned === true
        const rest = state.pinnedSkills.filter(name => name !== skill)
        state = { ...state, pinnedSkills: pinned ? [...rest, skill] : rest }
        return commit(state)
      }
      case 'hideSkill': {
        const skill = requireSkill(body.skill)
        const hiddenNow = body.hidden === true
        const rest = state.hiddenSkills.filter(name => name !== skill)
        state = { ...state, hiddenSkills: hiddenNow ? [...rest, skill] : rest }
        return commit(state)
      }
      default:
        throw new Error(`unknown operation "${op}"`)
    }
  }

  // Read-time hide overlay: next model step's catalog and every skill-tool
  // lookup observe the current hidden set without touching skill files.
  ctx.effect(() => installRegistryOverlay(ctx, () => hidden), 'skills-control: registry overlay')

  ctx.effect(() => ctx.connection.fetch.register({
    path: STATE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => json(state),
  }), 'skills-control: state route')

  ctx.effect(() => ctx.connection.fetch.register({
    path: MUTATE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body = {}
      try {
        body = await request.json()
      } catch {
        return json({ error: 'invalid JSON body' }, 400)
      }
      try {
        return json(mutate(body))
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : String(error) }, 400)
      }
    },
  }), 'skills-control: mutate route')
}
