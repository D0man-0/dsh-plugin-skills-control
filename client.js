/**
 * Skill control, browser half.
 *
 * Decorates the built-in `/` skill trigger source (name `skill`) so the picker
 * shows collapsible packs, pinned packs/skills, and a Hidden pack at the
 * bottom, and adds a manager dialog (composer "Skills" button and an optional
 * `/skills` command) that edits the Host-held organization state.
 *
 * Packs expand as a drill-down submenu using the pipeline's existing drill
 * action and breadcrumb header: choosing a pack rewrites the draft token to
 * `/<packId>/`, the source then lists that pack's skills, and the root crumb
 * (or Backspace) collapses it back. The underlying skills, user-explicit
 * `/name` invocation, reference highlighting, and preview stay owned by the
 * shipped ui-skill plugin.
 *
 * There is no public service for replacing a registered trigger source, so
 * this module wraps the concrete InputTriggerService's registration and the
 * currently registered `skill` source; every failure is contained and leaves
 * the stock picker untouched.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-skills-control',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React
    const h = React.createElement

    const NS = 'skillsControl'
    const STATE_URL = 'api/skills-control/state'
    const MUTATE_URL = 'api/skills-control/mutate'
    const STYLE_ID = 'dsh-skills-control-styles'
    const CORDIS_ORIGINAL = Symbol.for('cordis.original')
    const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
    const PACK_ID = /^[a-z0-9][a-z0-9-]*$/
    const STATE_TTL_MS = 4000
    const HIDDEN_ID = '~hidden'

    const en = {
      'trigger.label': 'Skills',
      'trigger.title': 'Manage skill packs, pins, and visibility',
      'section.pinnedPacks': 'Pinned packs',
      'section.pinnedSkills': 'Pinned skills',
      'section.packs': 'Packs',
      'section.skills': 'Skills',
      'section.hidden': 'Hidden',
      'hiddenPack': 'Hidden',
      'pack.count': '{count} skills',
      'crumb.root': 'All skills',
      'manager.title': 'Skill control',
      'manager.open': 'Manage skill packs, pins, and visibility',
      'manager.hint': 'Packs group skills in the / menu. Hidden skills stay usable by typing /name, but are removed from the agent catalog and the skill tool.',
      'manager.packs': 'Packs',
      'manager.skills': 'Skills',
      'manager.newPackName': 'New pack name',
      'manager.create': 'Create',
      'manager.delete': 'Delete',
      'manager.deleteHint': 'Deletes the pack only; its skills stay available.',
      'manager.rename': 'Rename',
      'manager.save': 'Save',
      'manager.cancel': 'Cancel',
      'manager.emptyPacks': 'No packs yet.',
      'manager.emptyPack': 'Empty pack',
      'manager.noSkills': 'No user-invocable skills are available in this session.',
      'manager.noMatches': 'Nothing matches this filter.',
      'manager.search': 'Filter skills',
      'manager.pack': 'Pack',
      'manager.noPack': 'No pack',
      'manager.pin': 'Pin',
      'manager.unpin': 'Unpin',
      'manager.hide': 'Hide from agent',
      'manager.unhide': 'Show to agent',
      'manager.hideShort': 'Hide',
      'manager.unhideShort': 'Show',
      'manager.removeFromPack': 'Remove from pack',
      'manager.unavailable': 'unavailable in this session',
      'manager.loading': 'Loading skills…',
      'manager.loadFailed': 'Failed to load skills: {error}',
      'manager.saveFailed': 'Failed to save: {error}',
      'manager.close': 'Close',
      'manager.modelOff': 'agent-hidden',
      'manager.hiddenChip': 'Hidden from the agent',
      'manager.noSession': 'Open a chat session to manage skills.',
    }
    const ru = {
      'trigger.label': 'Скиллы',
      'trigger.title': 'Управление паками, закреплением и видимостью скиллов',
      'section.pinnedPacks': 'Закреплённые паки',
      'section.pinnedSkills': 'Закреплённые скиллы',
      'section.packs': 'Паки',
      'section.skills': 'Скиллы',
      'section.hidden': 'Скрытые',
      'hiddenPack': 'Скрытые',
      'pack.count': 'Скиллов: {count}',
      'crumb.root': 'Все скиллы',
      'manager.title': 'Управление скиллами',
      'manager.open': 'Паки, закрепление и видимость скиллов',
      'manager.hint': 'Паки группируют скиллы в меню /. Скрытые скиллы по-прежнему вызываются через /имя, но исчезают из каталога агента и инструмента skill.',
      'manager.packs': 'Паки',
      'manager.skills': 'Скиллы',
      'manager.newPackName': 'Название нового пака',
      'manager.create': 'Создать',
      'manager.delete': 'Удалить',
      'manager.deleteHint': 'Удаляется только пак; его скиллы остаются доступны.',
      'manager.rename': 'Переименовать',
      'manager.save': 'Сохранить',
      'manager.cancel': 'Отмена',
      'manager.emptyPacks': 'Паков пока нет.',
      'manager.emptyPack': 'Пустой пак',
      'manager.noSkills': 'В этой сессии нет доступных пользователю скиллов.',
      'manager.noMatches': 'По фильтру ничего не найдено.',
      'manager.search': 'Фильтр скиллов',
      'manager.pack': 'Пак',
      'manager.noPack': 'Без пака',
      'manager.pin': 'Закрепить',
      'manager.unpin': 'Открепить',
      'manager.hide': 'Скрыть от агента',
      'manager.unhide': 'Показать агенту',
      'manager.hideShort': 'Скрыть',
      'manager.unhideShort': 'Показать',
      'manager.removeFromPack': 'Убрать из пака',
      'manager.unavailable': 'недоступен в этой сессии',
      'manager.loading': 'Загрузка скиллов…',
      'manager.loadFailed': 'Не удалось загрузить скиллы: {error}',
      'manager.saveFailed': 'Не удалось сохранить: {error}',
      'manager.close': 'Закрыть',
      'manager.modelOff': 'скрыт от агента',
      'manager.hiddenChip': 'Скрыт от агента',
      'manager.noSession': 'Откройте чат, чтобы управлять скиллами.',
    }

    const CSS = `
.sc-trigger { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35)); border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; white-space: nowrap; }
.sc-trigger:hover { background: var(--dsw-alias-interactive-bg-hover); }
.sc-trigger:focus-visible { outline: 2px solid var(--dsw-alias-label-primary-bluish, #4c8bf5); outline-offset: 1px; }
.sc-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
  padding: 16px; background: rgba(0, 0, 0, .45); pointer-events: auto; }
.sc-dialog { width: min(760px, calc(100vw - 32px)); max-height: min(82vh, 760px); display: flex; flex-direction: column;
  overflow: hidden; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35)); border-radius: 12px;
  background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-base, #1c1d21));
  color: var(--dsw-alias-label-primary); box-shadow: 0 18px 48px rgba(0, 0, 0, .32); }
.sc-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25)); }
.sc-title { flex: 1 1 auto; min-width: 0; font-size: 15px; font-weight: 600; }
.sc-body { padding: 12px 16px 16px; overflow: auto; display: flex; flex-direction: column; gap: 14px; }
.sc-section-title { margin: 4px 0 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 600; letter-spacing: .03em; }
.sc-muted { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1.35; }
.sc-error { padding: 8px 10px; border: 1px solid var(--dsw-alias-state-error-primary, #c94a4a); border-radius: 8px;
  color: var(--dsw-alias-state-error-primary, #e06c6c); font-size: 12px; white-space: pre-wrap; }
.sc-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sc-grow { flex: 1 1 auto; min-width: 0; }
.sc-spacer { flex: 1 1 auto; }
.sc-input { flex: 1 1 auto; min-width: 0; height: 28px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35));
  border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; }
.sc-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.sc-input:focus-visible { outline: 2px solid var(--dsw-alias-label-primary-bluish, #4c8bf5); outline-offset: -1px; }
.sc-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35)); border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; white-space: nowrap; }
.sc-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.sc-btn:focus-visible { outline: 2px solid var(--dsw-alias-label-primary-bluish, #4c8bf5); outline-offset: 1px; }
.sc-btn:disabled { opacity: .5; cursor: default; }
.sc-btn[data-active='true'] { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-state-business-primary, #4c8bf5); }
.sc-btn-primary { border-color: var(--dsw-alias-state-business-primary, #4c8bf5); color: var(--dsw-alias-label-primary); }
.sc-danger { color: var(--dsw-alias-state-error-primary, #e06c6c); }
.sc-pack-card { display: flex; flex-direction: column; gap: 6px; padding: 8px; margin-bottom: 6px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25)); border-radius: 8px; }
.sc-pack-head { flex-wrap: wrap; }
.sc-pack-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.sc-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.sc-chip { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; padding: 2px 4px 2px 8px;
  border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); font-size: 12px; }
.sc-chip[data-muted='true'] { color: var(--dsw-alias-label-tertiary); }
.sc-chip-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-chip-x { flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 50%; background: transparent; color: inherit; font: inherit; line-height: 1; cursor: pointer; }
.sc-chip-x:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.sc-chip-x:disabled { opacity: .45; cursor: default; }
.sc-skills-list { display: flex; flex-direction: column; gap: 2px; }
.sc-skill-row { padding: 4px 0; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.14)); }
.sc-skill-row[data-hidden='true'] .sc-skill-name { color: var(--dsw-alias-label-tertiary); }
.sc-skill-info { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.sc-skill-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.sc-skill-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.sc-badge { align-self: flex-start; padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12));
  color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 16px; }
.sc-controls { flex: none; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.sc-select { height: 26px; max-width: 160px; padding: 0 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35));
  border-radius: 6px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-base, #1c1d21));
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
.sc-select:focus-visible { outline: 2px solid var(--dsw-alias-label-primary-bluish, #4c8bf5); outline-offset: 1px; }
@media (max-width: 640px) {
  .sc-dialog { max-height: 90vh; }
  .sc-skill-row { align-items: flex-start; flex-direction: column; gap: 6px; }
  .sc-controls { justify-content: flex-start; }
  .sc-select { max-width: 100%; }
}
`

    /** Build a small translator used only when a slot provides no locale seat. */
    function makeFallbackT(dict) {
      return (key, params) => {
        const template = dict[key] ?? en[key] ?? key
        return String(template).replace(/\{(\w+)\}/g, (match, name) =>
          params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
      }
    }
    const fallbackT = makeFallbackT(en)

    /** Attach the stylesheet once; the caller removes it on disposal. */
    function ensureStyles() {
      const existing = document.getElementById(STYLE_ID)
      if (existing !== null) return existing
      const tag = document.createElement('style')
      tag.id = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
      return tag
    }

    /** Tiny external store with a stable subscribe/getSnapshot pair. */
    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        get: () => value,
        set(next) {
          value = next
          for (const listener of [...listeners]) {
            try {
              listener()
            } catch (error) {
              console.error('[skills-control] store listener failed:', error)
            }
          }
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
    }

    /** Empty client-side organization state. */
    function emptyState() {
      return { version: 1, packs: [], pinnedSkills: [], hiddenSkills: [] }
    }

    /** Keep only unique valid skill names. */
    function uniqueSkillNames(value) {
      const names = []
      const seen = new Set()
      if (!Array.isArray(value)) return names
      for (const item of value) {
        if (typeof item !== 'string' || !SKILL_NAME.test(item) || seen.has(item)) continue
        seen.add(item)
        names.push(item)
      }
      return names
    }

    /** Normalize a state payload from the Host. */
    function normalizeState(raw) {
      const state = emptyState()
      if (!raw || typeof raw !== 'object') return state
      const used = new Set()
      if (Array.isArray(raw.packs)) {
        for (const entry of raw.packs) {
          if (!entry || typeof entry !== 'object') continue
          const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 80) : ''
          let id = typeof entry.id === 'string' && PACK_ID.test(entry.id) ? entry.id : ''
          if (id === '' || used.has(id)) {
            let n = 1
            while (used.has(`pack-${n}`)) n += 1
            id = `pack-${n}`
          }
          used.add(id)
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

    const stateStore = createStore(emptyState())
    const managerStore = createStore({ open: false, sessionId: '' })
    let stateFetchedAt = 0
    let stateFetch = null

    /** Refresh organization state from the Host (throttled); never rejects. */
    async function refreshState(force = false) {
      if (!force && stateFetchedAt > 0 && Date.now() - stateFetchedAt < STATE_TTL_MS) return stateStore.get()
      if (stateFetch !== null) return stateFetch
      stateFetch = (async () => {
        try {
          const response = await fetch(STATE_URL, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = await response.json()
          stateStore.set(normalizeState(data))
          stateFetchedAt = Date.now()
        } catch (error) {
          console.error('[skills-control] state fetch failed:', error)
        } finally {
          stateFetch = null
        }
        return stateStore.get()
      })()
      return stateFetch
    }

    /** Send one mutation and adopt the returned state. */
    async function mutate(body) {
      const response = await fetch(MUTATE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok) {
        const message = data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`
        throw new Error(message)
      }
      const next = normalizeState(data)
      stateStore.set(next)
      stateFetchedAt = Date.now()
      return next
    }

    function openManager(sessionId) {
      managerStore.set({ open: true, sessionId: typeof sessionId === 'string' ? sessionId : '' })
    }

    function closeManager() {
      managerStore.set({ open: false, sessionId: '' })
    }

    function errorMessage(error) {
      if (error instanceof Error) return error.message
      return String(error)
    }

    /** Bound service handles, filled by apply(). */
    let boundSessions = null
    let boundSkillsRemote = null

    /** Fetch the session's user-invocable skill catalog for the manager. */
    async function fetchCatalog(sessionId, signal) {
      if (boundSessions === null || boundSkillsRemote === null) throw new Error('session services are unavailable')
      if (typeof sessionId !== 'string' || sessionId === '') throw new Error('no session selected')
      if (boundSessions.binding(sessionId) === undefined) throw new Error('session is not retained')
      return boundSessions.using(sessionId, { source: 'skillsControlCatalog', signal }, async (reference) => {
        if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('aborted')
        const snapshot = reference.binding.session.getSnapshot()
        if (snapshot.openState !== 'open') {
          throw snapshot.openError ?? new Error(`session "${sessionId}" is not open`)
        }
        const result = await boundSkillsRemote.list({ sessionId }, signal)
        if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('aborted')
        if (!result.ok) {
          throw new Error(result.error ? `${result.error.code}: ${result.error.message}` : 'skills/list failed')
        }
        return result.value.skills
      })
    }

    /** Case-insensitive match score: exact/prefix/substring/ordered subsequence. */
    function scoreMatch(text, query) {
      if (query === '') return 1
      const haystack = String(text).toLowerCase()
      const needle = String(query).toLowerCase()
      if (haystack === needle) return 100
      if (haystack.startsWith(needle)) return 50
      if (haystack.includes(needle)) return 20
      let at = 0
      for (const char of haystack) {
        if (char === needle[at]) at += 1
        if (at === needle.length) return 10
      }
      return 0
    }

    function makeSkillRow(candidate) {
      const row = {
        name: candidate.name,
        value: JSON.stringify({ kind: 'skill', name: candidate.name }),
      }
      if (candidate.label !== undefined) row.label = candidate.label
      if (candidate.description !== undefined) row.description = candidate.description
      if (candidate.icon !== undefined) row.icon = candidate.icon
      return row
    }

    function makePackRow(pack, byName, hiddenNames, t) {
      const count = pack.skills.filter(name => byName.has(name) && !hiddenNames.has(name)).length
      return {
        name: `${pack.id}/`,
        label: pack.name,
        description: t('pack.count', { count }),
        icon: 'folder',
        drill: true,
        value: JSON.stringify({ kind: 'pack', id: pack.id, mention: `/${pack.id}/` }),
      }
    }

    function makeHiddenPackRow(count, t) {
      return {
        name: `${HIDDEN_ID}/`,
        label: t('hiddenPack'),
        description: t('pack.count', { count }),
        icon: 'folder',
        drill: true,
        value: JSON.stringify({ kind: 'pack', id: HIDDEN_ID, mention: `/${HIDDEN_ID}/` }),
      }
    }

    function parseValue(value) {
      if (typeof value !== 'string') return undefined
      try {
        return JSON.parse(value)
      } catch {
        return undefined
      }
    }

    /** Sort a candidate list in place by query score when a query is present. */
    function sortCandidates(candidates, query) {
      if (query === '') return
      const scores = new Map(candidates.map(candidate => [candidate, scoreMatch(candidate.name, query)]))
      candidates.sort((left, right) => scores.get(right) - scores.get(left))
    }

    /** Sort a pack list in place by query score over display name and id. */
    function sortPacks(packs, query) {
      if (query === '') return
      const scores = new Map(packs.map(pack => [pack, Math.max(scoreMatch(pack.name, query), scoreMatch(pack.id, query))]))
      packs.sort((left, right) => scores.get(right) - scores.get(left))
    }

    /** Build one `/` candidate list from the stock skill rows and the org state. */
    function buildCandidates(base, rawState, req, t) {
      const state = rawState && typeof rawState === 'object' ? rawState : emptyState()
      const query = typeof req?.query === 'string' ? req.query : ''
      const byName = new Map()
      for (const candidate of base) {
        if (candidate && typeof candidate.name === 'string' && !byName.has(candidate.name)) {
          byName.set(candidate.name, candidate)
        }
      }
      if (byName.size === 0) return []

      const hiddenNames = new Set(state.hiddenSkills)
      const pinnedNames = new Set(state.pinnedSkills)
      const hiddenRows = state.hiddenSkills.filter(name => byName.has(name)).map(name => byName.get(name))
      const hiddenPackLabel = t('hiddenPack')

      // Pack scope: `/<packId>/<filter>`.
      const hiddenMatch = /^~hidden\/(.*)$/.exec(query)
      if (hiddenMatch !== null) {
        const filter = hiddenMatch[1]
        const rows = hiddenRows
          .filter(candidate => filter === '' || scoreMatch(candidate.name, filter) > 0)
        if (filter !== '') rows.sort((left, right) => scoreMatch(right.name, filter) - scoreMatch(left.name, filter))
        return rows.map(makeSkillRow)
      }
      const packMatch = /^([a-z0-9][a-z0-9-]*)\/(.*)$/.exec(query)
      if (packMatch !== null) {
        const pack = state.packs.find(entry => entry.id === packMatch[1])
        if (pack !== undefined) {
          const filter = packMatch[2]
          const rows = []
          for (const name of pack.skills) {
            const candidate = byName.get(name)
            if (candidate === undefined || hiddenNames.has(name)) continue
            if (filter !== '' && scoreMatch(name, filter) === 0) continue
            rows.push(candidate)
          }
          if (filter !== '') rows.sort((left, right) => scoreMatch(right.name, filter) - scoreMatch(left.name, filter))
          return rows.map(makeSkillRow)
        }
      }

      const searching = query !== ''
      const visiblePacks = state.packs.filter(pack =>
        pack.skills.some(name => byName.has(name) && !hiddenNames.has(name)))
      const packOf = new Map()
      for (const pack of visiblePacks) {
        for (const name of pack.skills) {
          if (!packOf.has(name)) packOf.set(name, pack.id)
        }
      }

      const out = []
      const pushSection = (section, rows) => {
        for (const row of rows) out.push({ ...row, section })
      }
      const packMatches = pack =>
        !searching || scoreMatch(pack.name, query) > 0 || scoreMatch(pack.id, query) > 0

      // 1. Pinned packs.
      const pinnedPacks = visiblePacks.filter(pack => pack.pinned && packMatches(pack))
      sortPacks(pinnedPacks, query)
      pushSection(t('section.pinnedPacks'), pinnedPacks.map(pack => makePackRow(pack, byName, hiddenNames, t)))

      // 2. Pinned skills (hidden always wins over pin).
      const pinnedSkills = []
      for (const name of state.pinnedSkills) {
        const candidate = byName.get(name)
        if (candidate === undefined || hiddenNames.has(name)) continue
        if (searching && scoreMatch(name, query) === 0) continue
        pinnedSkills.push(candidate)
      }
      sortCandidates(pinnedSkills, query)
      pushSection(t('section.pinnedSkills'), pinnedSkills.map(makeSkillRow))

      // 3. Remaining packs.
      const loosePacks = visiblePacks.filter(pack => !pack.pinned && packMatches(pack))
      sortPacks(loosePacks, query)
      pushSection(t('section.packs'), loosePacks.map(pack => makePackRow(pack, byName, hiddenNames, t)))

      // 4. Skills. With an empty query only loose (unpacked) skills show;
      // typing searches every non-hidden skill directly, including pack members.
      const skills = []
      for (const candidate of base) {
        const name = candidate.name
        if (hiddenNames.has(name) || pinnedNames.has(name)) continue
        if (!searching) {
          if (packOf.has(name)) continue
          skills.push(candidate)
        } else {
          if (scoreMatch(name, query) === 0) continue
          skills.push(candidate)
        }
      }
      sortCandidates(skills, query)
      pushSection(t('section.skills'), skills.map(makeSkillRow))

      // 5. Hidden pack / matching hidden skills, always last.
      if (hiddenRows.length > 0) {
        const hiddenItems = []
        const packMatchesQuery = !searching
          || scoreMatch(hiddenPackLabel, query) > 0
          || scoreMatch(HIDDEN_ID, query) > 0
          || scoreMatch('hidden', query) > 0
        if (packMatchesQuery) hiddenItems.push(makeHiddenPackRow(hiddenRows.length, t))
        if (searching) {
          const matches = hiddenRows.filter(candidate => scoreMatch(candidate.name, query) > 0)
          matches.sort((left, right) => scoreMatch(right.name, query) - scoreMatch(left.name, query))
          for (const candidate of matches) hiddenItems.push(makeSkillRow(candidate))
        }
        pushSection(t('section.hidden'), hiddenItems)
      }
      return out
    }

    /** Breadcrumbs for the currently open pack scope. */
    function headerFor(req, rawState, t) {
      const state = rawState && typeof rawState === 'object' ? rawState : emptyState()
      const query = typeof req?.query === 'string' ? req.query : ''
      const root = { label: t('crumb.root'), value: JSON.stringify({ kind: 'root', mention: '/' }) }
      if (/^~hidden\/.*$/.test(query)) {
        return [
          root,
          { label: t('hiddenPack'), value: JSON.stringify({ kind: 'pack', id: HIDDEN_ID, mention: `/${HIDDEN_ID}/` }), current: true },
        ]
      }
      const match = /^([a-z0-9][a-z0-9-]*)\/.*$/.exec(query)
      if (match === null) return undefined
      const pack = state.packs.find(entry => entry.id === match[1])
      if (pack === undefined) return undefined
      return [
        root,
        { label: pack.name, value: JSON.stringify({ kind: 'pack', id: pack.id, mention: `/${pack.id}/` }), current: true },
      ]
    }

    /** Compact composer tool-row button that opens the manager. */
    function TriggerButton(props) {
      const t = typeof props?.t === 'function' ? props.t : fallbackT
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      if (sessionId === '') return null
      return h('button', {
        type: 'button',
        className: 'sc-trigger',
        title: t('trigger.title'),
        'aria-label': t('trigger.title'),
        onClick: () => openManager(sessionId),
      }, [
        h('svg', { key: 'icon', width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' }, [
          h('path', {
            key: 'path',
            d: 'M2 4.5h4l1.2 1.3H14v6.2H2z',
            stroke: 'currentColor',
            strokeWidth: 1.2,
            strokeLinejoin: 'round',
          }),
        ]),
        h('span', { key: 'label' }, t('trigger.label')),
      ])
    }

    /** Root-level modal dialog editing packs, pins, and hidden skills. */
    function ManagerOverlay(props) {
      const t = typeof props?.t === 'function' ? props.t : fallbackT
      const tRef = useRef(t)
      tRef.current = t
      const manager = useSyncExternalStore(managerStore.subscribe, managerStore.get, managerStore.get)
      const state = useSyncExternalStore(stateStore.subscribe, stateStore.get, stateStore.get)
      const [catalog, setCatalog] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [filter, setFilter] = useState('')
      const [newPackName, setNewPackName] = useState('')
      const [editing, setEditing] = useState(null)
      const searchRef = useRef(null)
      const open = manager.open
      const sessionId = manager.sessionId

      useEffect(() => {
        if (!open) return
        setFilter('')
        setNewPackName('')
        setEditing(null)
        setError('')
        setCatalog(null)
      }, [open, sessionId])

      useEffect(() => {
        if (!open || sessionId === '') return undefined
        let cancelled = false
        const abort = new AbortController()
        void refreshState(true)
        fetchCatalog(sessionId, abort.signal).then(
          list => {
            if (!cancelled) setCatalog(Array.isArray(list) ? list : [])
          },
          failure => {
            if (cancelled) return
            setCatalog([])
            setError(tRef.current('manager.loadFailed', { error: errorMessage(failure) }))
          },
        )
        return () => {
          cancelled = true
          abort.abort()
        }
      }, [open, sessionId])

      useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape' || event.defaultPrevented) return
          event.stopPropagation()
          closeManager()
        }
        document.addEventListener('keydown', onKeyDown)
        const timer = setTimeout(() => { searchRef.current?.focus() }, 0)
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          clearTimeout(timer)
        }
      }, [open])

      const act = useCallback(async body => {
        setBusy(true)
        setError('')
        try {
          await mutate(body)
          return true
        } catch (failure) {
          setError(tRef.current('manager.saveFailed', { error: errorMessage(failure) }))
          return false
        } finally {
          setBusy(false)
        }
      }, [])

      if (!open) return null

      const packs = state.packs
      const hiddenSet = new Set(state.hiddenSkills)
      const pinnedSet = new Set(state.pinnedSkills)
      const catalogList = Array.isArray(catalog) ? catalog : []
      const catalogNames = new Set(catalogList.map(skill => skill.name))
      const packOf = new Map()
      for (const pack of packs) {
        for (const name of pack.skills) {
          if (!packOf.has(name)) packOf.set(name, pack.id)
        }
      }
      const needle = filter.trim().toLowerCase()
      const visibleSkills = [...catalogList]
        .sort((left, right) => left.name.localeCompare(right.name))
        .filter(skill => needle === ''
          || skill.name.toLowerCase().includes(needle)
          || String(skill.description ?? '').toLowerCase().includes(needle))

      const createPack = async () => {
        const name = newPackName.trim()
        if (name === '' || busy) return
        if (await act({ op: 'createPack', name })) setNewPackName('')
      }
      const submitRename = async (id, value) => {
        const name = value.trim()
        if (name === '' || busy) return
        if (await act({ op: 'renamePack', id, name })) setEditing(null)
      }

      const packsChildren = [
        h('div', { key: 'title', className: 'sc-section-title' }, t('manager.packs')),
        h('div', { key: 'new', className: 'sc-row' }, [
          h('input', {
            key: 'input',
            className: 'sc-input',
            type: 'text',
            value: newPackName,
            maxLength: 80,
            placeholder: t('manager.newPackName'),
            onChange: event => setNewPackName(event.target.value),
            onKeyDown: event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void createPack()
              }
            },
          }),
          h('button', {
            key: 'create',
            type: 'button',
            className: 'sc-btn sc-btn-primary',
            disabled: busy || newPackName.trim() === '',
            onClick: () => { void createPack() },
          }, t('manager.create')),
        ]),
      ]
      if (packs.length === 0) {
        packsChildren.push(h('div', { key: 'empty', className: 'sc-muted' }, t('manager.emptyPacks')))
      }
      for (const pack of packs) {
        const editingThis = editing !== null && editing.id === pack.id
        const head = []
        if (editingThis) {
          head.push(h('input', {
            key: 'rename-input',
            className: 'sc-input',
            type: 'text',
            value: editing.name,
            maxLength: 80,
            autoFocus: true,
            onChange: event => setEditing({ id: pack.id, name: event.target.value }),
            onKeyDown: event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submitRename(pack.id, editing.name)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setEditing(null)
              }
            },
          }))
          head.push(h('button', {
            key: 'save',
            type: 'button',
            className: 'sc-btn sc-btn-primary',
            disabled: busy || editing.name.trim() === '',
            onClick: () => { void submitRename(pack.id, editing.name) },
          }, t('manager.save')))
          head.push(h('button', {
            key: 'cancel',
            type: 'button',
            className: 'sc-btn',
            onClick: () => setEditing(null),
          }, t('manager.cancel')))
        } else {
          const memberCount = pack.skills.filter(name => catalogNames.has(name) && !hiddenSet.has(name)).length
          head.push(h('button', {
            key: 'pin',
            type: 'button',
            className: 'sc-btn',
            'aria-pressed': pack.pinned,
            'data-active': pack.pinned ? 'true' : 'false',
            disabled: busy,
            title: t(pack.pinned ? 'manager.unpin' : 'manager.pin'),
            onClick: () => { void act({ op: 'pinPack', id: pack.id, pinned: !pack.pinned }) },
          }, pack.pinned ? '★' : '☆'))
          head.push(h('span', { key: 'name', className: 'sc-pack-name' }, pack.name))
          head.push(h('span', { key: 'count', className: 'sc-muted' }, t('pack.count', { count: memberCount })))
          head.push(h('span', { key: 'spacer', className: 'sc-spacer' }))
          head.push(h('button', {
            key: 'rename',
            type: 'button',
            className: 'sc-btn',
            disabled: busy,
            onClick: () => setEditing({ id: pack.id, name: pack.name }),
          }, t('manager.rename')))
          head.push(h('button', {
            key: 'delete',
            type: 'button',
            className: 'sc-btn sc-danger',
            disabled: busy,
            title: t('manager.deleteHint'),
            onClick: () => { void act({ op: 'deletePack', id: pack.id }) },
          }, t('manager.delete')))
        }
        const members = []
        if (pack.skills.length === 0) {
          members.push(h('span', { key: 'empty', className: 'sc-muted' }, t('manager.emptyPack')))
        }
        for (const name of pack.skills) {
          const available = catalogNames.has(name)
          members.push(h('span', {
            key: `member-${name}`,
            className: 'sc-chip',
            'data-muted': !available || hiddenSet.has(name) ? 'true' : 'false',
          }, [
            h('span', {
              key: 'name',
              className: 'sc-chip-name',
              title: available ? (hiddenSet.has(name) ? t('manager.hiddenChip') : name) : t('manager.unavailable'),
            }, available ? name : `${name} · ${t('manager.unavailable')}`),
            h('button', {
              key: 'remove',
              type: 'button',
              className: 'sc-chip-x',
              'aria-label': t('manager.removeFromPack'),
              title: t('manager.removeFromPack'),
              disabled: busy,
              onClick: () => { void act({ op: 'assignSkill', skill: name, id: null }) },
            }, '×'),
          ]))
        }
        packsChildren.push(h('div', { key: `pack-${pack.id}`, className: 'sc-pack-card' }, [
          h('div', { key: 'head', className: 'sc-row sc-pack-head' }, head),
          h('div', { key: 'members', className: 'sc-chips' }, members),
        ]))
      }

      const skillsChildren = [
        h('div', { key: 'title', className: 'sc-section-title' }, t('manager.skills')),
        h('div', { key: 'filter', className: 'sc-row' }, [
          h('input', {
            key: 'input',
            ref: searchRef,
            className: 'sc-input',
            type: 'search',
            value: filter,
            placeholder: t('manager.search'),
            onChange: event => setFilter(event.target.value),
          }),
        ]),
      ]
      if (sessionId === '') {
        skillsChildren.push(h('div', { key: 'no-session', className: 'sc-muted' }, t('manager.noSession')))
      } else if (catalog === null) {
        skillsChildren.push(h('div', { key: 'loading', className: 'sc-muted' }, t('manager.loading')))
      } else if (visibleSkills.length === 0) {
        skillsChildren.push(h('div', {
          key: 'empty',
          className: 'sc-muted',
        }, catalogList.length === 0 ? t('manager.noSkills') : t('manager.noMatches')))
      } else {
        const rows = []
        for (const skill of visibleSkills) {
          const hiddenNow = hiddenSet.has(skill.name)
          const pinnedNow = pinnedSet.has(skill.name)
          const packId = packOf.get(skill.name) ?? ''
          const info = [
            h('span', { key: 'name', className: 'sc-skill-name' }, skill.name),
          ]
          if (skill.modelInvocable === false) {
            info.push(h('span', { key: 'badge', className: 'sc-badge' }, t('manager.modelOff')))
          }
          info.push(h('span', {
            key: 'desc',
            className: 'sc-skill-desc',
            title: skill.description ?? '',
          }, skill.description ?? ''))
          rows.push(h('div', {
            key: skill.name,
            className: 'sc-skill-row sc-row',
            'data-hidden': hiddenNow ? 'true' : 'false',
          }, [
            h('div', { key: 'info', className: 'sc-skill-info' }, info),
            h('div', { key: 'controls', className: 'sc-controls' }, [
              h('select', {
                key: 'pack',
                className: 'sc-select',
                value: packId,
                disabled: busy,
                title: t('manager.pack'),
                'aria-label': t('manager.pack'),
                onChange: event => {
                  const value = event.target.value
                  void act({ op: 'assignSkill', skill: skill.name, id: value === '' ? null : value })
                },
              }, [
                h('option', { key: 'none', value: '' }, t('manager.noPack')),
                ...packs.map(pack => h('option', { key: pack.id, value: pack.id }, pack.name)),
              ]),
              h('button', {
                key: 'pin',
                type: 'button',
                className: 'sc-btn',
                'aria-pressed': pinnedNow,
                'data-active': pinnedNow ? 'true' : 'false',
                disabled: busy,
                title: t(pinnedNow ? 'manager.unpin' : 'manager.pin'),
                onClick: () => { void act({ op: 'pinSkill', skill: skill.name, pinned: !pinnedNow }) },
              }, t(pinnedNow ? 'manager.unpin' : 'manager.pin')),
              h('button', {
                key: 'hide',
                type: 'button',
                className: 'sc-btn',
                'aria-pressed': hiddenNow,
                'data-active': hiddenNow ? 'true' : 'false',
                disabled: busy,
                title: t(hiddenNow ? 'manager.unhide' : 'manager.hide'),
                onClick: () => { void act({ op: 'hideSkill', skill: skill.name, hidden: !hiddenNow }) },
              }, t(hiddenNow ? 'manager.unhideShort' : 'manager.hideShort')),
            ]),
          ]))
        }
        skillsChildren.push(h('div', { key: 'list', className: 'sc-skills-list' }, rows))
      }

      return h('div', {
        className: 'sc-backdrop',
        role: 'presentation',
        onMouseDown: event => {
          if (event.target === event.currentTarget) closeManager()
        },
      }, h('div', {
        className: 'sc-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('manager.title'),
      }, [
        h('div', { key: 'head', className: 'sc-head' }, [
          h('div', { key: 'title', className: 'sc-title' }, t('manager.title')),
          h('button', {
            key: 'close',
            type: 'button',
            className: 'sc-btn',
            title: t('manager.close'),
            'aria-label': t('manager.close'),
            onClick: closeManager,
          }, '×'),
        ]),
        h('div', { key: 'body', className: 'sc-body' }, [
          error !== '' ? h('div', { key: 'error', className: 'sc-error', role: 'alert' }, error) : null,
          h('div', { key: 'hint', className: 'sc-muted' }, t('manager.hint')),
          h('div', { key: 'packs', className: 'sc-section' }, packsChildren),
          h('div', { key: 'skills', className: 'sc-section' }, skillsChildren),
        ]),
      ]))
    }

    return {
      inject: ['slots', 'locale', 'inputTriggers', 'sessions', 'remote', 'remote.skills'],
      apply(ctx) {
        boundSessions = ctx.sessions
        boundSkillsRemote = ctx.remote.skills

        ctx.effect(() => {
          const tag = ensureStyles()
          return () => { tag?.remove() }
        }, 'skills-control: styles')
        ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'skills-control: dictionaries')
        const t = ctx.locale.bind(NS)
        // Warm the organization state so the first `/` header pass already
        // knows about pack scopes without waiting for candidates to settle.
        void refreshState(true)

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'skills-control',
          order: 50,
          locale: NS,
        }, TriggerButton))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'skills-control-manager',
          order: 50,
          locale: NS,
        }, ManagerOverlay))

        ctx.inject(['commandUi'], (scope) => {
          scope.effect(() => scope.commandUi.register({
            name: 'skills',
            label: () => t('manager.title'),
            description: () => t('manager.open'),
            available: () => true,
            ui: {
              kind: 'action',
              run: (session) => { openManager(session?.sessionId) },
            },
          }), 'skills-control: /skills command')
        })

        // Wrap the concrete input-trigger service so the shipped `skill`
        // source is decorated whether it registered before or after us.
        let raw
        try {
          const service = ctx.inputTriggers
          raw = service[CORDIS_ORIGINAL] ?? service
        } catch (error) {
          console.warn('[skills-control] cannot reach the input trigger service; / picker integration is disabled:', error)
          return
        }
        if (!raw || !raw.live || !Array.isArray(raw.live.sources) || typeof raw.registerSource !== 'function') {
          console.warn('[skills-control] input trigger service has an unknown shape; / picker integration is disabled')
          return
        }

        const decorated = new Map()

        const decorateSkillSource = source => {
          if (!source || source.trigger !== '/' || source.name !== 'skill') return
          if (source.__skillsControlDecorated === true) return
          try {
            const previous = {
              candidates: source.candidates,
              onPick: source.onPick,
              header: source.header,
              hadHeader: Object.hasOwn(source, 'header'),
            }
            const originalCandidates = source.candidates.bind(source)
            const originalOnPick = source.onPick.bind(source)
            source.candidates = async (session, req) => {
              const [base, state] = await Promise.all([
                originalCandidates(session, { ...req, query: '' }),
                refreshState(false),
              ])
              if (req?.signal?.aborted) return []
              if (!Array.isArray(base) || base.length === 0) return []
              return buildCandidates(base, state, req, t)
            }
            source.header = (_session, req) => headerFor(req, stateStore.get(), t)
            source.onPick = pick => {
              const value = parseValue(pick?.candidate?.value)
              if (value?.kind === 'skill' && typeof value.name === 'string') return { text: `/${value.name} ` }
              if ((value?.kind === 'pack' || value?.kind === 'root') && typeof value.mention === 'string') {
                return { text: value.mention }
              }
              return originalOnPick(pick)
            }
            Object.defineProperty(source, '__skillsControlDecorated', {
              configurable: true,
              writable: true,
              value: true,
            })
            decorated.set(source, previous)
          } catch (error) {
            console.warn('[skills-control] cannot decorate the skill trigger source:', error)
          }
        }

        const restoreSource = (source, previous) => {
          source.candidates = previous.candidates
          source.onPick = previous.onPick
          if (previous.hadHeader) source.header = previous.header
          else delete source.header
          delete source.__skillsControlDecorated
        }

        const originalRegister = raw.registerSource
        const hadOwnRegister = Object.hasOwn(raw, 'registerSource')
        const wrappedRegister = function (source) {
          decorateSkillSource(source)
          return originalRegister.call(raw, source)
        }
        try {
          Object.defineProperty(raw, 'registerSource', {
            configurable: true,
            writable: true,
            value: wrappedRegister,
          })
        } catch (error) {
          console.warn('[skills-control] cannot wrap input trigger registration:', error)
        }
        for (const source of [...raw.live.sources]) decorateSkillSource(source)

        ctx.effect(() => () => {
          if (raw.registerSource === wrappedRegister) {
            if (hadOwnRegister) {
              Object.defineProperty(raw, 'registerSource', {
                configurable: true,
                writable: true,
                value: originalRegister,
              })
            } else {
              delete raw.registerSource
            }
          }
          for (const [source, previous] of decorated) restoreSource(source, previous)
          decorated.clear()
        }, 'skills-control: / source decoration')
      },
    }
  },
})
