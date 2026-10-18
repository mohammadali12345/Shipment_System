import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { cn } from '../../lib/cn'

export interface MasterRow {
  id: string
  name: string
  active: boolean
  subtitle?: string
}

interface SettingsMasterListProps {
  rows: MasterRow[]
  addPlaceholder: string
  onAdd: (name: string) => Promise<void>
  onUpdate: (id: string, input: { name?: string; active?: boolean }) => Promise<void>
  addPending?: boolean
  updatePending?: boolean
}

export function SettingsMasterList({
  rows,
  addPlaceholder,
  onAdd,
  onUpdate,
  addPending,
  updatePending,
}: SettingsMasterListProps) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')

  return (
    <>
      <ul className="ui-inset flex flex-col gap-1 p-2">
        {rows.length === 0 ? (
          <li className="px-2 py-3 text-[13px] text-[var(--color-text-muted)]">None yet.</li>
        ) : (
          rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-2 py-2 last:border-0"
            >
              {editingId === row.id ? (
                <>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className={cn(inputClassName, 'min-w-[140px] flex-1')}
                  />
                  <Button
                    size="sm"
                    disabled={updatePending || !editName.trim()}
                    onClick={async () => {
                      await onUpdate(row.id, { name: editName.trim() })
                      setEditingId(null)
                    }}
                  >
                    Save
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setEditingId(null)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                    {row.name}
                    {row.subtitle ? (
                      <span className="ml-2 text-[11px] font-normal text-[var(--color-text-muted)]">{row.subtitle}</span>
                    ) : null}
                  </span>
                  <StatusBadge label={row.active ? 'Active' : 'Inactive'} variant={row.active ? 'success' : 'neutral'} />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingId(row.id)
                      setEditName(row.name)
                    }}
                  >
                    Edit
                  </Button>
                  {row.active ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={updatePending}
                      onClick={() => onUpdate(row.id, { active: false })}
                    >
                      Deactivate
                    </Button>
                  ) : (
                    <Button size="sm" disabled={updatePending} onClick={() => onUpdate(row.id, { active: true })}>
                      Activate
                    </Button>
                  )}
                </>
              )}
            </li>
          ))
        )}
      </ul>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <FormField label="Add">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={addPlaceholder}
            className={inputClassName}
          />
        </FormField>
        <Button
          className="self-end"
          disabled={addPending || !newName.trim()}
          onClick={async () => {
            await onAdd(newName.trim())
            setNewName('')
          }}
        >
          + Add
        </Button>
      </div>
    </>
  )
}
