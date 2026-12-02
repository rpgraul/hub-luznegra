import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { useProjectMembers } from '@/hooks/useProjectMembers'
import { notifyAssigneesByEmail } from '@/lib/api/email'
import { userColor } from '@/utils/colors'
import type { Task } from '@/types/database'

interface AssigneePopoverProps {
  task: Task
  currentUserId?: string
  onUpdateAssignees: (nextAssignees: string[], primary: string | null) => Promise<unknown> | void
  align?: 'left' | 'right'
  compact?: boolean
}

export default function AssigneePopover({
  task,
  currentUserId,
  onUpdateAssignees,
  align = 'left',
  compact = false,
}: AssigneePopoverProps) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const { members, memberOf } = useProjectMembers(null)

  const assigneeIds =
    task.assignees && task.assignees.length > 0
      ? task.assignees
      : task.assigned_to
        ? [task.assigned_to]
        : []

  function togglePopover() {
    if (open) {
      setOpen(false)
      return
    }
    const rect = rootRef.current?.getBoundingClientRect()
    if (rect) {
      const width = 240
      const estHeight = 260
      const left =
        align === 'right'
          ? Math.max(8, rect.right - width)
          : Math.min(rect.left, window.innerWidth - width - 8)
      const top =
        rect.bottom + estHeight > window.innerHeight && rect.top > estHeight
          ? Math.max(8, rect.top - estHeight)
          : rect.bottom + 6
      setCoords({ top, left })
    }
    setQuery('')
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggleUser(userId: string) {
    const isSelected = assigneeIds.includes(userId)
    const next = isSelected
      ? assigneeIds.filter((id) => id !== userId)
      : [...assigneeIds, userId]
    const primary = next[0] ?? null

    void Promise.resolve(onUpdateAssignees(next, primary)).then(() => {
      if (!isSelected && userId !== currentUserId) {
        void notifyAssigneesByEmail(task.id, [userId])
      }
    })
  }

  const filteredMembers = query.trim()
    ? members.filter((m) => {
        const name = (m.full_name || m.username || '').toLowerCase()
        return name.includes(query.trim().toLowerCase()) || m.username.toLowerCase().includes(query.trim().toLowerCase())
      })
    : members

  const avatarSize = compact ? 'size-5' : 'size-6'

  return (
    <div
      ref={rootRef}
      className="relative inline-flex items-center"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center -space-x-1">
        {assigneeIds.map((userId) => {
          const member = memberOf(userId)
          const displayName = member?.full_name || member?.username || 'Responsável'
          const initials = (member?.username || displayName || userId).slice(0, 2).toUpperCase()
          return (
            <button
              key={userId}
              type="button"
              onClick={togglePopover}
              title={`${displayName} (clique para alterar responsáveis)`}
              className={`flex ${avatarSize} shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white shadow-2xs transition hover:scale-110 hover:z-10 cursor-pointer ring-1.5 ring-background overflow-hidden`}
              style={{ backgroundColor: userColor(userId) }}
            >
              {member?.avatar_url ? (
                <img
                  src={member.avatar_url}
                  alt={displayName}
                  className="size-full object-cover"
                  onError={(e) => {
                    ;(e.currentTarget as HTMLElement).style.display = 'none'
                  }}
                />
              ) : (
                initials
              )}
            </button>
          )
        })}

        <button
          type="button"
          onClick={togglePopover}
          title="Adicionar ou remover responsável"
          aria-label="Adicionar responsável"
          className={`flex ${avatarSize} shrink-0 items-center justify-center rounded-full border border-dashed border-border/80 bg-background/70 text-muted-foreground/70 hover:text-primary hover:border-primary transition cursor-pointer ${
            assigneeIds.length > 0 ? 'ml-1' : ''
          }`}
        >
          <i className="fa-solid fa-plus text-[8px]" />
        </button>
      </div>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[9999] w-60 rounded-xl border border-border bg-popover p-2 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-100"
          >
            <div className="mb-1.5 flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1">
              <i className="fa-solid fa-magnifying-glass text-[10px] text-muted-foreground" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar pessoa..."
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
            <div className="max-h-52 space-y-0.5 overflow-y-auto">
              {filteredMembers.length === 0 ? (
                <div className="py-3 text-center text-[11px] text-muted-foreground">
                  Nenhum usuário encontrado.
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const selected = assigneeIds.includes(m.id)
                  const name = m.full_name || m.username
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleUser(m.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition cursor-pointer ${
                        selected
                          ? 'bg-primary/10 font-semibold text-primary'
                          : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      <span
                        className="flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white overflow-hidden"
                        style={{ backgroundColor: userColor(m.id) }}
                      >
                        {m.avatar_url ? (
                          <img
                            src={m.avatar_url}
                            alt={name}
                            className="size-full object-cover"
                          />
                        ) : (
                          name.charAt(0).toUpperCase()
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{name}</span>
                      {m.role === 'collaborator' && (
                        <span className="shrink-0 rounded bg-muted px-1 py-0.2 text-[9px] font-medium text-muted-foreground">
                          Colab.
                        </span>
                      )}
                      {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                    </button>
                  )
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
