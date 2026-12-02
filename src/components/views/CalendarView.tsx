import { useState, useMemo } from 'react'
import { Calendar, momentLocalizer, type View, type EventProps } from 'react-big-calendar'
import type { withDragAndDropProps } from 'react-big-calendar/lib/addons/dragAndDrop'
import { withDragAndDrop } from '@/lib/withDragAndDrop'
import 'react-big-calendar/lib/css/react-big-calendar.css'
import 'react-big-calendar/lib/addons/dragAndDrop/styles.css'
import moment from 'moment/min/moment-with-locales'
import { toast, Button } from '@heroui/react'
import StatusFilter from '@/components/tasks/StatusFilter'
import { userColor } from '@/utils/colors'
import { formatDateWithWeekday, todayIso } from '@/utils/format'
import { getStatusColor, getStatusLabel, PRIORITY_LABELS, statusInkOnHex } from '@/utils/status'
import type { KanbanStatusConfig, Project, Task, TaskStatus } from '@/types/database'
import type { ProjectMember } from '@/lib/api/members'

moment.locale('pt-br')
const localizer = momentLocalizer(moment)
const DnDCalendar = withDragAndDrop<CalendarEvent>(Calendar)

interface CalendarEvent {
  id: string
  title: string
  start: Date
  end: Date
  allDay: boolean
  isOverdue: boolean
  task: Task
}

interface CalendarViewProps {
  tasks: Task[]
  projects?: Project[]
  activeProjectId?: string | null
  statuses?: KanbanStatusConfig[]
  memberOf?: (id: string | null) => ProjectMember | null
  onOpenTask: (task: Task) => void
  onSelectSlot: (start: Date) => void
  updateTask: (args: { id: string; patch: Partial<Task> }) => Promise<unknown>
}

const MESSAGES = {
  allDay: 'Dia inteiro',
  previous: 'Anterior',
  next: 'Próximo',
  today: 'Hoje',
  month: 'Mês',
  week: 'Semana',
  day: 'Dia',
  agenda: 'Agenda',
  date: 'Data',
  time: 'Hora',
  event: 'Evento',
  noEventsInRange: 'Sem entregas no período.',
  showMore: (total: number) => `+${total} mais`,
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function toDate(iso: string | null): Date | null {
  if (!iso) return null
  const parts = iso.split('-').map(Number)
  if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return null
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0)
}

export default function CalendarView({
  tasks,
  projects = [],
  activeProjectId,
  statuses,
  memberOf,
  onOpenTask,
  onSelectSlot,
  updateTask,
}: CalendarViewProps) {
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date())
  const [currentView, setCurrentView] = useState<View>('month')
  const [statusFilter, setStatusFilter] = useState<TaskStatus[]>([])
  const [hovered, setHovered] = useState<{ task: Task; x: number; y: number } | null>(null)

  const today = todayIso()

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>()
    projects.forEach((p) => map.set(p.id, p))
    return map
  }, [projects])

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const t of tasks) {
      if (t.due_date || t.start_date) {
        counts[t.status] = (counts[t.status] ?? 0) + 1
      }
    }
    return counts
  }, [tasks])

  const events: CalendarEvent[] = useMemo(() => {
    return tasks
      .filter((t) => statusFilter.length === 0 || statusFilter.includes(t.status))
      .map((task) => {
        const targetDateStr = task.due_date ?? task.start_date
        const targetDate = toDate(targetDateStr)
        if (!targetDate) return null

        const isOverdue = task.status !== 'done' && !!task.due_date && today > task.due_date

        return {
          id: task.id,
          title: task.title,
          start: targetDate,
          end: addDays(targetDate, 1),
          allDay: true,
          isOverdue,
          task,
        }
      })
      .filter((event): event is CalendarEvent => event !== null)
  }, [tasks, statusFilter, today])

  const handleEventDrop: withDragAndDropProps<CalendarEvent>['onEventDrop'] = ({
    event,
    start,
  }) => {
    const newDue = moment(start).format('YYYY-MM-DD')
    const patch: Partial<Task> = { due_date: newDue }
    if (event.task.start_date && event.task.start_date > newDue) {
      patch.start_date = newDue
    }
    void updateTask({ id: event.task.id, patch })
      .then(() => toast.success(`Prazo movido para ${formatDateWithWeekday(newDue)}`))
      .catch(() => toast.danger('Não foi possível salvar a data.'))
  }

  function CustomEventComponent({ event }: EventProps<CalendarEvent>) {
    const task = event.task
    const isDone = task.status === 'done'
    const isOverdue = event.isOverdue
    const statusColor = getStatusColor(task.status, statuses)

    return (
      <div
        onMouseEnter={(e) => setHovered({ task, x: e.clientX, y: e.clientY })}
        onMouseMove={(e) => setHovered({ task, x: e.clientX, y: e.clientY })}
        onMouseLeave={() => setHovered(null)}
        className={`flex h-full w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] leading-tight transition select-none ${
          isDone ? 'opacity-60' : ''
        }`}
      >
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: isOverdue ? '#f43f5e' : statusColor }}
        />
        <span
          className={`min-w-0 flex-1 truncate font-medium ${
            isDone
              ? 'line-through text-muted-foreground'
              : isOverdue
                ? 'font-semibold text-rose-600 dark:text-rose-400'
                : 'text-foreground'
          }`}
        >
          {task.title}
        </span>
      </div>
    )
  }

  function CustomDateHeader({ date, label }: { date: Date; label: string }) {
    const now = new Date()
    const isToday =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()

    return (
      <div className="flex items-center justify-between px-1.5 py-0.5 group/header">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSelectSlot(date)
          }}
          title={`Criar nova tarefa em ${label}`}
          className="size-4.5 rounded flex items-center justify-center text-[10px] text-muted-foreground/40 hover:text-primary hover:bg-primary/10 transition opacity-0 group-hover/header:opacity-100 cursor-pointer"
        >
          <i className="fa-solid fa-plus text-[9px]" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSelectSlot(date)
          }}
          title={`Criar nova tarefa em ${label}`}
          className={`text-xs font-bold transition hover:scale-110 cursor-pointer ${
            isToday
              ? 'size-6 rounded-full bg-[#7b68ee] text-white flex items-center justify-center shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {label}
        </button>
      </div>
    )
  }

  const hoveredTask = hovered?.task ?? null
  const hoveredProject =
    hoveredTask && !activeProjectId && hoveredTask.project_id
      ? projectMap.get(hoveredTask.project_id)
      : null
  const hoveredAssignees = useMemo(() => {
    if (!hoveredTask || !memberOf) return []
    const ids =
      hoveredTask.assignees && hoveredTask.assignees.length > 0
        ? hoveredTask.assignees
        : hoveredTask.assigned_to
          ? [hoveredTask.assigned_to]
          : []
    return ids.map((id) => memberOf(id)).filter((m): m is ProjectMember => !!m)
  }, [hoveredTask, memberOf])

  return (
    <div className="relative flex h-full flex-col bg-background p-4 select-none">
      {/* Toolbar limpa */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-2 text-xs backdrop-blur shadow-2xs">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-foreground">
            {events.length} entrega{events.length !== 1 ? 's' : ''}
          </span>
          <StatusFilter
            selected={statusFilter}
            onChange={setStatusFilter}
            statuses={statuses}
            counts={statusCounts}
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden md:inline text-[11px] text-muted-foreground">
            Passe o mouse para ver detalhes • Arraste para mudar o prazo
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7.5 gap-1.5 text-xs font-semibold cursor-pointer"
            onPress={() => setCurrentDate(new Date())}
          >
            <i className="fa-solid fa-calendar-day text-xs" />
            <span>Hoje</span>
          </Button>
        </div>
      </div>

      {/* Calendar Area */}
      <div className="h-full min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-background shadow-xs">
        <DnDCalendar
          localizer={localizer}
          events={events}
          date={currentDate}
          onNavigate={(newDate) => setCurrentDate(newDate)}
          view={currentView}
          onView={(newView) => setCurrentView(newView)}
          views={['month', 'week', 'day'] as View[]}
          messages={MESSAGES}
          culture="pt-br"
          selectable
          resizable={false}
          longPressThreshold={10}
          components={{
            event: CustomEventComponent,
            month: {
              dateHeader: CustomDateHeader,
            },
          }}
          onDrillDown={(date) => onSelectSlot(date)}
          onSelectEvent={(event) => {
            setHovered(null)
            onOpenTask(event.task)
          }}
          onSelectSlot={(slotInfo) => onSelectSlot(slotInfo.start)}
          onEventDrop={handleEventDrop}
          eventPropGetter={(event) => {
            const isOverdue = event.isOverdue
            const statusColor = getStatusColor(event.task.status, statuses)
            return {
              style: {
                backgroundColor: isOverdue ? 'rgba(244, 63, 94, 0.12)' : `${statusColor}18`,
                border: `1px solid ${isOverdue ? 'rgba(244, 63, 94, 0.4)' : `${statusColor}45`}`,
                borderRadius: '6px',
                padding: '1px 2px',
                minHeight: '22px',
                color: 'inherit',
                boxShadow: 'none',
              },
            }
          }}
        />
      </div>

      {/* Hover Card detalhado */}
      {hovered && hoveredTask && (
        <div
          className="pointer-events-none fixed z-[300] w-72 rounded-xl border border-border bg-popover p-3 text-xs text-popover-foreground shadow-2xl animate-in fade-in-0 duration-75"
          style={{
            left: Math.min(hovered.x + 14, window.innerWidth - 300),
            top: Math.min(Math.max(hovered.y - 20, 8), window.innerHeight - 210),
          }}
        >
          <div className="font-bold text-foreground leading-snug mb-2">
            {hoveredTask.title}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {(() => {
              const color = getStatusColor(hoveredTask.status, statuses)
              return (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: color, color: statusInkOnHex(color) }}
                >
                  {getStatusLabel(hoveredTask.status, statuses)}
                </span>
              )
            })()}
            <span className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
              Prioridade: {PRIORITY_LABELS[hoveredTask.priority] || hoveredTask.priority}
            </span>
            {hoveredProject && (
              <span
                className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  color: hoveredProject.color || '#7b68ee',
                  backgroundColor: `${hoveredProject.color || '#7b68ee'}18`,
                }}
              >
                {hoveredProject.name}
              </span>
            )}
          </div>

          <div className="space-y-1 text-[11px] text-muted-foreground border-t border-border/60 pt-2">
            {hoveredTask.start_date && (
              <div>
                <i className="fa-regular fa-calendar mr-1.5 text-[10px]" />
                Início: <strong className="text-foreground">{formatDateWithWeekday(hoveredTask.start_date)}</strong>
              </div>
            )}
            <div>
              <i className="fa-solid fa-flag-checkered mr-1.5 text-[10px] text-emerald-600" />
              Entrega: <strong className="text-foreground">{formatDateWithWeekday(hoveredTask.due_date ?? hoveredTask.start_date)}</strong>
            </div>
          </div>

          {hoveredAssignees.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
              {hoveredAssignees.map((m) => {
                const name = m.full_name || m.username
                return (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground"
                  >
                    <span
                      className="size-3.5 rounded-full flex items-center justify-center text-[8px] font-bold text-white"
                      style={{ backgroundColor: userColor(m.id) }}
                    >
                      {name.charAt(0).toUpperCase()}
                    </span>
                    {name}
                  </span>
                )
              })}
            </div>
          )}

          {((hoveredTask.tags ?? []).length > 0 || (hoveredTask.categories ?? []).length > 0) && (
            <div className="mt-2 flex flex-wrap gap-1 border-t border-border/60 pt-1.5">
              {(hoveredTask.tags ?? []).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-[#7b68ee]/10 px-1.5 py-0.5 text-[9px] font-semibold text-[#7b68ee]"
                >
                  #{tag}
                </span>
              ))}
              {(hoveredTask.categories ?? []).map((cat) => (
                <span
                  key={cat}
                  className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground"
                >
                  {cat}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
