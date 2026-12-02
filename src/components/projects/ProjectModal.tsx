import { useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { toast, Button, Dropdown } from '@heroui/react'
import {
  createProject,
  updateProject,
  archiveProject,
  getProjectMemberIds,
  setProjectMembers,
} from '@/lib/api/projects'
import { useProjectMembers } from '@/hooks/useProjectMembers'
import { useAuth } from '@/hooks/useAuth'
import { userColor } from '@/utils/colors'
import KanbanStatusEditor from '@/components/projects/KanbanStatusEditor'
import type { KanbanStatusConfig, Project, ProjectFolder } from '@/types/database'

const PROJECT_COLORS = [
  '#7b68ee',
  '#3b82f6',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
  '#f97316',
]

interface ProjectModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project?: Project | null
  folders?: ProjectFolder[]
  defaultFolderId?: string | null
  initialTab?: 'geral' | 'kanban'
  onSaved: (project: Project) => void
  onDeleted?: (projectId: string) => void
}

export default function ProjectModal({
  open,
  onOpenChange,
  project,
  folders = [],
  defaultFolderId = null,
  initialTab = 'geral',
  onSaved,
  onDeleted,
}: ProjectModalProps) {
  const { user } = useAuth()
  const isCollaborator = user?.role === 'collaborator'
  const isEditing = !!project
  const { members: allUsers } = useProjectMembers(null)
  const [tab, setTab] = useState<'geral' | 'kanban'>('geral')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState(PROJECT_COLORS[0])
  const [folderId, setFolderId] = useState<string | null>(null)
  const [kanbanStatuses, setKanbanStatuses] = useState<KanbanStatusConfig[] | null>(null)
  const [selectedMembers, setSelectedMembers] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiving, setArchiving] = useState(false)

  useEffect(() => {
    if (open) {
      setTab(initialTab)
      if (project) {
        setName(project.name)
        setDescription(project.description ?? '')
        setColor(project.color || PROJECT_COLORS[0])
        setFolderId(project.folder_id ?? null)
        setKanbanStatuses(project.kanban_statuses ?? null)
        getProjectMemberIds(project.id).then(setSelectedMembers).catch(() => setSelectedMembers([]))
      } else {
        setName('')
        setDescription('')
        setColor(PROJECT_COLORS[0])
        setFolderId(defaultFolderId)
        setKanbanStatuses(null)
        setSelectedMembers([])
      }
      setConfirmArchive(false)
    }
  }, [open, project, defaultFolderId, initialTab])

  const inheritedFolderStatuses = folderId
    ? folders.find((f) => f.id === folderId)?.kanban_statuses ?? undefined
    : undefined

  if (!open) return null

  function toggleMember(userId: string) {
    setSelectedMembers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    )
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return

    setSubmitting(true)
    try {
      if (isEditing && project) {
        const updated = await updateProject({
          id: project.id,
          name: name.trim(),
          description: description.trim() || null,
          color,
          folder_id: folderId,
          kanban_statuses: kanbanStatuses,
        })
        await setProjectMembers(project.id, selectedMembers)
        toast.success('Projeto atualizado com sucesso!')
        onOpenChange(false)
        onSaved(updated)
      } else {
        const created = await createProject({
          name: name.trim(),
          description: description.trim() || null,
          color,
          folder_id: folderId,
          kanban_statuses: kanbanStatuses,
        })
        await setProjectMembers(created.id, selectedMembers)
        toast.success('Projeto criado com sucesso!')
        onOpenChange(false)
        onSaved(created)
      }
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível salvar o projeto.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleArchive() {
    if (!project) return
    setArchiving(true)
    try {
      await archiveProject(project.id)
      toast.success('Projeto arquivado com sucesso.')
      setConfirmArchive(false)
      onOpenChange(false)
      onDeleted?.(project.id)
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível arquivar o projeto.',
      )
    } finally {
      setArchiving(false)
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
        onClick={() => onOpenChange(false)}
      >
        <div
          className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in zoom-in-95"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5 bg-card">
            <div className="flex items-center gap-2">
              <div
                className="flex size-7 items-center justify-center rounded-lg shadow-2xs"
                style={{ backgroundColor: `${color}20`, color }}
              >
                <i className={`fa-solid ${isEditing ? 'fa-folder-open' : 'fa-folder-plus'} text-xs`} />
              </div>
              <h2 className="text-sm font-bold text-foreground">
                {isEditing ? 'Editar Espaço / Projeto' : 'Novo Espaço / Projeto'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Fechar"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <i className="fa-solid fa-xmark text-sm" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-border bg-muted/20 px-5 pt-2 gap-2">
            <button
              type="button"
              onClick={() => setTab('geral')}
              className={`border-b-2 px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                tab === 'geral'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <i className="fa-solid fa-sliders mr-1.5 text-[10px]" />
              Geral
            </button>
            <button
              type="button"
              onClick={() => setTab('kanban')}
              className={`border-b-2 px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                tab === 'kanban'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <i className="fa-solid fa-columns mr-1.5 text-[10px]" />
              Kanban (Status)
            </button>
          </div>

          {/* Form Body */}
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {tab === 'geral' ? (
              <>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Nome do Projeto *</label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ex: Catálogo 2026, Marketing, Editorial..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none shadow-2xs"
              />
            </div>

            {folders.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Pasta</label>
                {(() => {
                  const selectedFolder = folderId
                    ? folders.find((f) => f.id === folderId) ?? null
                    : null
                  return (
                    <Dropdown.Root>
                      <Dropdown.Trigger aria-label="Selecionar pasta" className="w-full">
                        <span className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground shadow-2xs transition hover:border-primary/60">
                          <span className="flex min-w-0 items-center gap-2 truncate">
                            {selectedFolder ? (
                              <>
                                <i
                                  className="fa-solid fa-folder text-xs shrink-0"
                                  style={{ color: selectedFolder.color || '#7b68ee' }}
                                />
                                <span className="truncate font-medium">{selectedFolder.name}</span>
                              </>
                            ) : (
                              <>
                                <i className="fa-solid fa-layer-group text-xs text-muted-foreground shrink-0" />
                                <span className="truncate text-muted-foreground">Sem pasta (raiz)</span>
                              </>
                            )}
                          </span>
                          <i className="fa-solid fa-chevron-down text-[10px] text-muted-foreground shrink-0" />
                        </span>
                      </Dropdown.Trigger>
                      <Dropdown.Popover className="min-w-[260px]">
                        <Dropdown.Menu aria-label="Pastas">
                          <Dropdown.Item key="__none" onAction={() => setFolderId(null)}>
                            <div className="flex w-full items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-2 text-muted-foreground">
                                <i className="fa-solid fa-layer-group text-xs w-3.5 text-center" />
                                <span>Sem pasta (raiz)</span>
                              </span>
                              {folderId === null && <Check className="size-3.5 text-primary" />}
                            </div>
                          </Dropdown.Item>
                          {folders.map((f) => (
                            <Dropdown.Item key={f.id} onAction={() => setFolderId(f.id)}>
                              <div className="flex w-full items-center justify-between gap-2 text-xs">
                                <span className="flex min-w-0 items-center gap-2 truncate">
                                  <i
                                    className="fa-solid fa-folder text-xs w-3.5 text-center shrink-0"
                                    style={{ color: f.color || '#7b68ee' }}
                                  />
                                  <span className="truncate font-medium">{f.name}</span>
                                </span>
                                {folderId === f.id && <Check className="size-3.5 shrink-0 text-primary" />}
                              </div>
                            </Dropdown.Item>
                          ))}
                        </Dropdown.Menu>
                      </Dropdown.Popover>
                    </Dropdown.Root>
                  )
                })()}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Descrição</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="O que este projeto abrange?"
                rows={2}
                className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none shadow-2xs"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">Cor do Projeto</label>
              <div className="flex flex-wrap items-center gap-2">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={`Cor ${c}`}
                    className={`flex size-7 cursor-pointer items-center justify-center rounded-full transition-transform ${
                      color === c ? 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {color === c && <Check className="size-4 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Membros com acesso */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Membros com acesso
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {selectedMembers.filter((id) => allUsers.find((u) => u.id === id)?.role === 'collaborator').length} selecionado(s)
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                A equipe da Luz Negra tem acesso a tudo. Selecione abaixo os membros que terão acesso a este projeto.
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1.5 rounded-lg border border-border/80 bg-background/50">
                {allUsers.filter((u) => u.role === 'collaborator').length === 0 ? (
                  <span className="text-[11px] text-muted-foreground p-1">
                    Nenhum membro cadastrado para acesso específico no momento.
                  </span>
                ) : (
                  allUsers
                    .filter((u) => u.role === 'collaborator')
                    .map((u) => {
                      const isSelected = selectedMembers.includes(u.id)
                      const name = u.full_name || u.username
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => toggleMember(u.id)}
                          className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                            isSelected
                              ? 'bg-primary text-primary-foreground shadow-2xs font-semibold'
                              : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <span
                            className="flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                            style={{ backgroundColor: userColor(u.id) }}
                          >
                            {name.charAt(0).toUpperCase()}
                          </span>
                          <span>{name}</span>
                          {isSelected && <Check className="size-3 stroke-[3]" />}
                        </button>
                      )
                    })
                )}
              </div>
            </div>
              </>
            ) : (
              <KanbanStatusEditor
                value={kanbanStatuses}
                onChange={setKanbanStatuses}
                baseStatuses={inheritedFolderStatuses}
                inheritLabel={
                  folderId
                    ? 'Herdar da pasta'
                    : 'Restaurar padrão'
                }
              />
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-border">
              {isEditing && !isCollaborator ? (
                <button
                  type="button"
                  onClick={() => setConfirmArchive(true)}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <i className="fa-solid fa-box-archive text-xs" />
                  <span>Arquivar</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg border border-border text-xs cursor-pointer shadow-2xs"
                  onPress={() => onOpenChange(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  className="rounded-lg bg-primary text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 cursor-pointer"
                  isDisabled={submitting || !name.trim()}
                >
                  {submitting ? 'Salvando...' : isEditing ? 'Salvar Alterações' : 'Criar Projeto'}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Confirmação de Arquivamento */}
      {confirmArchive && project && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => !archiving && setConfirmArchive(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 text-rose-500">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10">
                <i className="fa-solid fa-box-archive text-lg" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Arquivar Projeto?</h3>
                <p className="text-xs text-muted-foreground">{project.name}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              O projeto deixará de aparecer na lista lateral. Suas tarefas permanecerão salvas no histórico.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                disabled={archiving}
                onClick={() => setConfirmArchive(false)}
                className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition shadow-2xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={archiving}
                onClick={() => void handleArchive()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition shadow-xs disabled:opacity-60 cursor-pointer"
              >
                {archiving ? 'Arquivando...' : 'Sim, Arquivar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}