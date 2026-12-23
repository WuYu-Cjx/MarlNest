import type { MarlDatabase } from '../index'
import type { Provider } from '@shared/types'
import { newId, nowIso } from '../helpers'

export type ProviderInput = Omit<Provider, 'id' | 'created_at' | 'base_url' | 'api_key_enc'> & {
  id?: string
  base_url?: string | null
  api_key_enc?: string | null
}

const COLUMNS = 'id, kind, name, base_url, api_key_enc, enabled, created_at'

function rowToProvider(row: Record<string, unknown>): Provider {
  return {
    id: row.id as string,
    kind: row.kind as Provider['kind'],
    name: row.name as string,
    base_url: (row.base_url as string | null) ?? null,
    api_key_enc: (row.api_key_enc as string | null) ?? null,
    enabled: row.enabled as 0 | 1,
    created_at: row.created_at as string,
  }
}

export function createProviderRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO providers (id, kind, name, base_url, api_key_enc, enabled, created_at)
     VALUES (@id, @kind, @name, @base_url, @api_key_enc, @enabled, @created_at)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM providers WHERE id = ?`)
  const all = db.prepare(`SELECT ${COLUMNS} FROM providers ORDER BY created_at ASC`)
  const update = db.prepare(
    `UPDATE providers SET kind=@kind, name=@name, base_url=@base_url,
       api_key_enc=@api_key_enc, enabled=@enabled WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM providers WHERE id = ?')

  return {
    create(input: ProviderInput): Provider {
      const provider: Provider = {
        id: input.id ?? newId(),
        kind: input.kind,
        name: input.name,
        base_url: input.base_url ?? null,
        api_key_enc: input.api_key_enc ?? null,
        enabled: input.enabled,
        created_at: nowIso(),
      }
      insert.run(provider)
      return provider
    },
    get(id: string): Provider | undefined {
      const row = get.get(id)
      return row ? rowToProvider(row as Record<string, unknown>) : undefined
    },
    list(): Provider[] {
      return (all.all() as Record<string, unknown>[]).map(rowToProvider)
    },
    update(id: string, patch: Partial<ProviderInput>): Provider | undefined {
      const current = this.get(id)
      if (!current) return undefined
      const next = { ...current, ...patch, id }
      update.run(next)
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
  }
}

export type ProviderRepository = ReturnType<typeof createProviderRepository>
