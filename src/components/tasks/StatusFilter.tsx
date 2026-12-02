import { Dropdown } from '@heroui/react'
import {
  DEFAULT_STATUS_CONFIGS,
  getStatusColor,
  getStatusLabel,
} from '@/utils/status'
import type { KanbanStatusConfig, TaskStatus } from '@/types/database'

interface StatusFilterProps {
  selected: TaskStatus[]
  onChange: (next: TaskStatus[]) => void
  statuses?: KanbanStatusConfig[]
  /** Contagem por status (opcional) para mostrar o que existe no filtro atual. */
  counts?: Record<string, number>
}

const ICONS: Record<string, string> = {
  uncertain: 'fa-circle-question',
  backlog: 'fa-inbox',
  todo: 'fa-circle',
  in_progress: 'fa-spinner',
  review: 'fa-magnifying-glass',
  financing: 'fa-hand-holding-dollar',
  funded: 'fa-sack-dollar',
  done: 'fa-circle-check',
}

/** Dropdown multi-seleção por status (a coluna do Kanban também é filtro aqui). */
export default function StatusFilter({
  selected,
  onChange,
  statuses,
  counts,
}: StatusFilterProps) {
  const options = statuses && statuses.length > 0 ? statuses : DEFAULT_STATUS_CONFIGS
  const allActive = selected.length === 0

  function toggle(status: TaskStatus) {
    onChange(
      selected.includes(status)
        ? selected.filter((s) => s !== status)
        : [...selected, status],
    )
  }

  const label = allActive
    ? 'Status'
    : selected.length === 1
      ? getStatusLabel(selected[0], options)
      : `${selected.length} status`

  return (
    <Dropdown.Root>
      <Dropdown.Trigger>
        <button
          type="button"
          title="Filtrar por status"
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-semibold transition ${
            allActive
              ? 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              : 'border-primary bg-primary/10 text-primary hover:bg-primary/15'
          }`}
        >
          <i className="fa-solid fa-filter text-[10px]" />
          <span className="max-w-[120px] truncate">{label}</span>
          {allActive ? (
            <i className="fa-solid fa-chevron-down text-[9px] opacity-60" />
          ) : (
            <span
              role="button"
              tabIndex={0}
              title="Limpar filtro"
              onClick={(e) => {
                e.stopPropagation()
                onChange([])
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation()
                  e.preventDefault()
                  onChange([])
                }
              }}
              className="flex size-4 items-center justify-center rounded hover:bg-primary/20"
            >
              <i className="fa-solid fa-xmark text-[9px]" />
            </span>
          )}
        </button>
      </Dropdown.Trigger>
      <Dropdown.Popover>
        <Dropdown.Menu className="min-w-[200px]">
          <Dropdown.Item key="__all" onAction={() => onChange([])} className="gap-2">
            <i
              className={`fa-solid ${allActive ? 'fa-square-check' : 'fa-square'} w-3.5 text-center`}
              style={allActive ? { color: getStatusColor('todo', options) } : undefined}
            />
            <span className="flex-1 font-semibold">Todos os status</span>
            {counts && (
              <span className="text-[10px] text-muted-foreground">
                {Object.values(counts).reduce((a, b) => a + b, 0)}
              </span>
            )}
          </Dropdown.Item>
          <Dropdown.Section>
            {options.map((st) => {
              const active = selected.includes(st.id)
              const icon = ICONS[st.id] ?? 'fa-circle-dot'
              const count = counts?.[st.id] ?? 0
              return (
                <Dropdown.Item
                  key={st.id}
                  onAction={() => toggle(st.id)}
                  className="gap-2"
                >
                  <i
                    className={`fa-solid ${active ? 'fa-square-check' : 'fa-square'} w-3.5 text-center`}
                    style={active ? { color: st.color } : undefined}
                  />
                  <i
                    className={`fa-solid ${icon} w-3.5 text-center text-[10px]`}
                    style={{ color: st.color }}
                  />
                  <span className="flex-1">{st.label}</span>
                  <span className="text-[10px] text-muted-foreground">{count}</span>
                </Dropdown.Item>
              )
            })}
          </Dropdown.Section>
          {!allActive && (
            <Dropdown.Section>
              <Dropdown.Item key="__clear" onAction={() => onChange([])}>
                <i className="fa-solid fa-xmark mr-2 w-3.5 text-center text-muted-foreground" />
                Limpar filtro
              </Dropdown.Item>
            </Dropdown.Section>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown.Root>
  )
}
