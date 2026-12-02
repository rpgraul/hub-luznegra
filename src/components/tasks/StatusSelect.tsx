import { Dropdown } from '@heroui/react'
import {
  DEFAULT_STATUS_CONFIGS,
  getStatusColor,
  getStatusLabel,
  statusInkOnHex,
} from '@/utils/status'
import type { KanbanStatusConfig, TaskStatus } from '@/types/database'

interface StatusSelectProps {
  value: TaskStatus
  onChange: (status: TaskStatus) => void
  statuses?: KanbanStatusConfig[]
  ariaLabel?: string
  size?: 'sm' | 'md'
  className?: string
}

export default function StatusSelect({
  value,
  onChange,
  statuses,
  ariaLabel,
  size = 'sm',
  className = '',
}: StatusSelectProps) {
  const options = statuses && statuses.length > 0 ? statuses : DEFAULT_STATUS_CONFIGS
  const currentColor = getStatusColor(value, options)
  const currentLabel = getStatusLabel(value, options)

  const triggerClass =
    size === 'md'
      ? 'w-full rounded-lg px-3 py-2 text-xs'
      : 'max-w-full rounded-full px-2 py-0.5 text-[11px]'

  return (
    <Dropdown.Root>
      <Dropdown.Trigger aria-label={ariaLabel}>
        <span
          title={ariaLabel}
          className={`status-select__trigger inline-flex cursor-pointer items-center justify-between gap-1.5 font-medium transition duration-150 hover:brightness-105 active:brightness-95 ${triggerClass} ${className}`}
          style={{ backgroundColor: currentColor }}
        >
          <span className="truncate">{currentLabel}</span>
          <i className="fa-solid fa-chevron-down shrink-0 text-[9px] opacity-80" />
        </span>
      </Dropdown.Trigger>
      <Dropdown.Popover className="status-select__popover min-w-[170px]">
        <Dropdown.Menu aria-label={ariaLabel ?? 'Status'}>
          {options.map((s) => (
            <Dropdown.Item
              key={s.id}
              onAction={() => onChange(s.id)}
              className="status-select__item"
            >
              <span
                className="status-select__pill flex w-full items-center justify-between gap-2 rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ backgroundColor: s.color, color: statusInkOnHex(s.color) }}
              >
                {s.label}
                {s.id === value && <i className="fa-solid fa-check text-[10px]" />}
              </span>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown.Root>
  )
}
