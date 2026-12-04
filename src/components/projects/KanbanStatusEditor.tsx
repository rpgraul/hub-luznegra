import { useState } from 'react'
import { DEFAULT_STATUS_CONFIGS } from '@/utils/status'
import type { KanbanStatusConfig } from '@/types/database'

const STATUS_PRESET_COLORS = [
  '#9CA3AF',
  '#6B7280',
  '#3B82F6',
  '#06B6D4',
  '#10B981',
  '#84CC16',
  '#D97706',
  '#8B5CF6',
  '#EC4899',
  '#EF4444',
]

interface KanbanStatusEditorProps {
  value: KanbanStatusConfig[] | null
  onChange: (next: KanbanStatusConfig[] | null) => void
  baseStatuses?: KanbanStatusConfig[]
  inheritLabel?: string
}

function slugifyStatusId(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return base || `status_${Date.now()}`
}

export default function KanbanStatusEditor({
  value,
  onChange,
  baseStatuses,
  inheritLabel = 'Restaurar padrão',
}: KanbanStatusEditorProps) {
  const [newLabel, setNewLabel] = useState('')
  const [newColor, setNewColor] = useState('#3B82F6')

  const fallbackList =
    baseStatuses && baseStatuses.length > 0 ? baseStatuses : DEFAULT_STATUS_CONFIGS
  const isCustom = value !== null && value.length > 0
  const list = isCustom ? value : fallbackList

  function editableCopy(): KanbanStatusConfig[] {
    return list.map((s) => ({ ...s }))
  }

  function updateItem(idx: number, patch: Partial<KanbanStatusConfig>) {
    const next = editableCopy()
    next[idx] = { ...next[idx], ...patch }
    onChange(next)
  }

  function moveItem(idx: number, dir: -1 | 1) {
    const next = editableCopy()
    const target = idx + dir
    if (target < 0 || target >= next.length) return
    const [item] = next.splice(idx, 1)
    next.splice(target, 0, item)
    onChange(next)
  }

  function removeItem(idx: number) {
    const next = editableCopy()
    if (next.length <= 1) return
    next.splice(idx, 1)
    onChange(next)
  }

  function addItem() {
    const label = newLabel.trim()
    if (!label) return
    const next = editableCopy()
    let id = slugifyStatusId(label)
    if (next.some((s) => s.id === id)) {
      id = `${id}_${Date.now().toString().slice(-4)}`
    }
    next.push({ id, label, color: newColor })
    onChange(next)
    setNewLabel('')
  }

  function addBuiltIn(st: KanbanStatusConfig) {
    const next = editableCopy()
    if (next.some((s) => s.id === st.id)) return
    next.push({ ...st })
    onChange(next)
  }

  const unusedBuiltIns = DEFAULT_STATUS_CONFIGS.filter(
    (def) => !list.some((s) => s.id === def.id),
  )

  return (
    <div className="space-y-2.5">
      {/* Cabeçalho compacto */}
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>
          <strong className="text-foreground">{list.length}</strong> status configurado{list.length !== 1 ? 's' : ''}
          <span className="ml-1 opacity-75">
            {!isCustom
              ? '(edite abaixo para personalizar — vale para todas as visões)'
              : '(vale para Gantt, Lista, Kanban e Calendário)'}
          </span>
        </span>
        {isCustom && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/10 transition cursor-pointer"
          >
            <i className="fa-solid fa-rotate-left mr-1 text-[10px]" />
            {inheritLabel}
          </button>
        )}
      </div>

      {/* Lista sempre editável */}
      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        {list.map((st, idx) => (
          <div
            key={st.id}
            className="flex items-center gap-2 rounded-lg border border-border/80 bg-background px-2.5 py-1.5 transition focus-within:border-primary"
          >
            <input
              type="color"
              value={st.color}
              onChange={(e) => updateItem(idx, { color: e.target.value })}
              aria-label={`Cor de ${st.label}`}
              title="Alterar cor"
              className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            <input
              type="text"
              value={st.label}
              onChange={(e) => updateItem(idx, { label: e.target.value })}
              aria-label={`Nome do status ${st.label}`}
              className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-foreground focus:outline-none"
            />
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => moveItem(idx, -1)}
                title="Mover para cima"
                className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 cursor-pointer"
              >
                <i className="fa-solid fa-chevron-up text-[9px]" />
              </button>
              <button
                type="button"
                disabled={idx === list.length - 1}
                onClick={() => moveItem(idx, 1)}
                title="Mover para baixo"
                className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 cursor-pointer"
              >
                <i className="fa-solid fa-chevron-down text-[9px]" />
              </button>
              <button
                type="button"
                disabled={list.length <= 1}
                onClick={() => removeItem(idx)}
                title="Remover status"
                className="flex size-5 items-center justify-center rounded text-rose-500/80 hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-[10px]" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Adicionar novo status */}
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-2">
        <div className="flex items-center gap-1">
          {STATUS_PRESET_COLORS.slice(0, 5).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setNewColor(c)}
              className={`size-4 rounded-full cursor-pointer ${
                newColor === c ? 'ring-2 ring-foreground ring-offset-1 ring-offset-background' : ''
              }`}
              style={{ backgroundColor: c }}
              aria-label={`Cor ${c}`}
            />
          ))}
          <input
            type="color"
            value={newColor}
            onChange={(e) => setNewColor(e.target.value)}
            className="size-5 cursor-pointer rounded border-0 bg-transparent p-0"
            title="Outra cor"
          />
        </div>
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addItem()
            }
          }}
          placeholder="Novo status (Enter)..."
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
        <button
          type="button"
          disabled={!newLabel.trim()}
          onClick={addItem}
          className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40 cursor-pointer"
        >
          + Adicionar
        </button>
      </div>

      {/* Chips rápidas para re-adicionar status padrão removidos */}
      {unusedBuiltIns.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] text-muted-foreground mr-1">Re-adicionar:</span>
          {unusedBuiltIns.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => addBuiltIn(st)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:border-primary hover:text-foreground transition cursor-pointer"
            >
              <span className="size-1.5 rounded-full" style={{ backgroundColor: st.color }} />
              + {st.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
