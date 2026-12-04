import type {
  KanbanStatusConfig,
  Project,
  ProjectFolder,
  TaskPriority,
  TaskStatus,
} from '@/types/database'

export const STATUS_LABELS: Record<string, string> = {
  uncertain: 'Incerto',
  backlog: 'Backlog',
  todo: 'A Fazer',
  in_progress: 'Em Andamento',
  review: 'Revisão',
  financing: 'Em Financiamento',
  funded: 'Financiado',
  done: 'Concluído',
}

export const STATUS_COLORS: Record<string, string> = {
  uncertain: '#9CA3AF',
  backlog: '#6B7280',
  todo: '#3B82F6',
  in_progress: '#D97706',
  review: '#8B5CF6',
  financing: '#06B6D4',
  funded: '#84CC16',
  done: '#10B981',
}

export const DEFAULT_STATUS_CONFIGS: KanbanStatusConfig[] = Object.keys(
  STATUS_LABELS,
).map((id) => ({
  id,
  label: STATUS_LABELS[id],
  color: STATUS_COLORS[id],
}))

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
}

export const PRIORITY_ICONS: Record<TaskPriority, string> = {
  low: 'fa-arrow-down',
  medium: 'fa-minus',
  high: 'fa-arrow-up',
  urgent: 'fa-triangle-exclamation',
}

/** Resolve a lista de status efetiva: Projeto -> Pasta -> Padrão global. */
export function resolveProjectStatuses(
  project?: Project | null,
  folder?: ProjectFolder | null,
): KanbanStatusConfig[] {
  if (project?.kanban_statuses && project.kanban_statuses.length > 0) {
    return project.kanban_statuses
  }
  if (folder?.kanban_statuses && folder.kanban_statuses.length > 0) {
    return folder.kanban_statuses
  }
  return DEFAULT_STATUS_CONFIGS
}

/** Resolve a lista de status efetiva a partir de projectId + listas de projetos/pastas. */
export function resolveStatusesByProjectId(
  projectId: string | null | undefined,
  projects: Project[],
  folders: ProjectFolder[] = [],
): KanbanStatusConfig[] {
  if (!projectId) return DEFAULT_STATUS_CONFIGS
  const project = projects.find((p) => p.id === projectId) ?? null
  const folder = project?.folder_id
    ? folders.find((f) => f.id === project.folder_id) ?? null
    : null
  return resolveProjectStatuses(project, folder)
}

export function getStatusColor(
  status: TaskStatus,
  statuses?: KanbanStatusConfig[],
): string {
  const custom = statuses?.find((s) => s.id === status)
  if (custom) return custom.color
  return STATUS_COLORS[status] ?? '#64748b'
}

export function getStatusLabel(
  status: TaskStatus,
  statuses?: KanbanStatusConfig[],
): string {
  const custom = statuses?.find((s) => s.id === status)
  if (custom) return custom.label
  return STATUS_LABELS[status] ?? status
}

export function statusColor(status: TaskStatus): string {
  return getStatusColor(status)
}

export function statusSoftBg(status: TaskStatus, statuses?: KanbanStatusConfig[]): string {
  return `${getStatusColor(status, statuses)}1F`
}

export function statusBorder(status: TaskStatus, statuses?: KanbanStatusConfig[]): string {
  return `${getStatusColor(status, statuses)}66`
}

/**
 * Cor de texto sobre o fundo sólido de uma cor hex.
 */
export function statusInkOnHex(hexColor: string): '#FFFFFF' | '#222222' {
  const hex = hexColor.replace('#', '')
  if (hex.length !== 6) return '#FFFFFF'
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  const lum = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
  const lumDark = 0.0159
  const contrastWhite = 1.05 / (lum + 0.05)
  const contrastDark = (lum + 0.05) / (lumDark + 0.05)
  return contrastWhite >= contrastDark ? '#FFFFFF' : '#222222'
}

export function statusInkOn(
  status: TaskStatus,
  statuses?: KanbanStatusConfig[],
): '#FFFFFF' | '#222222' {
  return statusInkOnHex(getStatusColor(status, statuses))
}

export function statusLabel(status: TaskStatus): string {
  return getStatusLabel(status)
}

export const TASK_STATUSES = Object.keys(STATUS_LABELS) as TaskStatus[]
export const TASK_PRIORITIES = Object.keys(PRIORITY_LABELS) as TaskPriority[]
