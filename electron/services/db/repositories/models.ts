import type { MarlDatabase } from '../index'
import type { Model } from '@shared/types'
import { newId } from '../helpers'

export type ModelInput = Omit<Model, 'id'> & { id?: string }

const COLUMNS =
  'id, provider_id, model_key, display_name, ctx_window, price_in, price_out, currency, capabilities_json, enabled'

function rowToModel(row: Record<string, unknown>): Model {
  return {
    id: row.id as string,
    provider_id: row.provider_id as string,
    model_key: row.model_key as string,
    display_name: row.display_name as string,
    ctx_window: row.ctx_window as number,
    price_in: row.price_in as number,
    price_out: row.price_out as number,
    currency: row.currency as string,
    capabilities_json: row.capabilities_json as string,
    enabled: row.enabled as 0 | 1,
  }
}

export function createModelRepository(db: MarlDatabase) {
  const insert = db.prepare(
    `INSERT INTO models (id, provider_id, model_key, display_name, ctx_window,
       price_in, price_out, currency, capabilities_json, enabled)
     VALUES (@id, @provider_id, @model_key, @display_name, @ctx_window,
       @price_in, @price_out, @currency, @capabilities_json, @enabled)`,
  )
  const get = db.prepare(`SELECT ${COLUMNS} FROM models WHERE id = ?`)
  const byProvider = db.prepare(
    `SELECT ${COLUMNS} FROM models WHERE provider_id = ? ORDER BY model_key`,
  )
  const update = db.prepare(
    `UPDATE models SET provider_id=@provider_id, model_key=@model_key, display_name=@display_name,
       ctx_window=@ctx_window, price_in=@price_in, price_out=@price_out, currency=@currency,
       capabilities_json=@capabilities_json, enabled=@enabled WHERE id=@id`,
  )
  const remove = db.prepare('DELETE FROM models WHERE id = ?')

  return {
    create(input: ModelInput): Model {
      const model: Model = { ...input, id: input.id ?? newId() }
      insert.run(model)
      return model
    },
    get(id: string): Model | undefined {
      const row = get.get(id)
      return row ? rowToModel(row as Record<string, unknown>) : undefined
    },
    listByProvider(providerId: string): Model[] {
      return (byProvider.all(providerId) as Record<string, unknown>[]).map(rowToModel)
    },
    update(id: string, patch: Partial<ModelInput>): Model | undefined {
      const current = this.get(id)
      if (!current) return undefined
      update.run({ ...current, ...patch, id })
      return this.get(id)
    },
    remove(id: string): boolean {
      return remove.run(id).changes > 0
    },
  }
}

export type ModelRepository = ReturnType<typeof createModelRepository>
