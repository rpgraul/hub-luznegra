import { useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { toast, Button } from '@heroui/react'
import {
  createFolder,
  updateFolder,
  deleteFolder,
  getFolderMemberIds,
  setFolderMembers,
} from '@/lib/api/folders'
import { useProjectMembers } from '@/hooks/useProjectMembers'
import { useAuth } from '@/hooks/useAuth'
import { userColor } from '@/utils/colors'
import KanbanStatusEditor from '@/components/projects/KanbanStatusEditor'
import type { KanbanStatusConfig, ProjectFolder } from '@/types/database'

const FOLDER_COLORS = [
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

interface FolderModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder?: ProjectFolder | null
  projectCount?: number
  onSaved: (folder: ProjectFolder) => void
  onDeleted?: (folderId: string) => void
}

export default function FolderModal({
  open,
  onOpenChange,
  folder,
  projectCount = 0,
  onSaved,
  onDeleted,
}: FolderModalProps) {
  const { user } = useAuth()
  const isCollaborator = user?.role === 'collaborator'
  const isEditing = !!folder
  const { members: allUsers } = useProjectMembers(null)

  const [tab, setTab] = useState<'geral' | 'kanban'>('geral')
  const [name, setName] = useState('')
  const [color, setColor] = useState(FOLDER_COLORS[0])
  const [selectedMembers, setSelectedMembers] = useState<string[]>([])
  const [kanbanStatuses, setKanbanStatuses] = useState<KanbanStatusConfig[] | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (open) {
      setTab('geral')
      setConfirmDeleteOpen(false)
      if (folder) {
        setName(folder.name)
        setColor(folder.color || FOLDER_COLORS[0])
        setKanbanStatuses(folder.kanban_statuses ?? null)
        getFolderMemberIds(folder.id).then(setSelectedMembers).catch(() => setSelectedMembers([]))
      } else {
        setName('')
        setColor(FOLDER_COLORS[0])
        setKanbanStatuses(null)
        setSelectedMembers([])
      }
    }
  }, [open, folder])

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
      if (isEditing && folder) {
        const updated = await updateFolder({
          id: folder.id,
          name: name.trim(),
          color,
          kanban_statuses: kanbanStatuses,
        })
        await setFolderMembers(folder.id, selectedMembers)
        toast.success('Pasta atualizada!')
        onOpenChange(false)
        onSaved(updated)
      } else {
        const created = await createFolder({
          name: name.trim(),
          color,
          kanban_statuses: kanbanStatuses,
        })
        await setFolderMembers(created.id, selectedMembers)
        toast.success('Pasta criada!')
        onOpenChange(false)
        onSaved(created)
      }
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível salvar a pasta.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(mode: 'move_out' | 'delete_projects') {
    if (!folder) return
    setDeleting(true)
    try {
      await deleteFolder(folder.id, mode)
      toast.success(
        mode === 'delete_projects'
          ? 'Pasta excluída e projetos arquivados.'
          : 'Pasta excluída e projetos movidos para fora dela.',
      )
      setConfirmDeleteOpen(false)
      onOpenChange(false)
      onDeleted?.(folder.id)
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível excluir a pasta.',
      )
    } finally {
      setDeleting(false)
    }
  }

  const collaborators = allUsers.filter((u) => u.role === 'collaborator')

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
        onClick={() => onOpenChange(false)}
      >
        <div
          className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in zoom-in-95"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5 bg-card">
            <div className="flex items-center gap-2">
              <div
                className="flex size-7 items-center justify-center rounded-lg shadow-2xs"
                style={{ backgroundColor: `${color}20`, color }}
              >
                <i className="fa-solid fa-folder text-xs" />
              </div>
              <h2 className="text-sm font-bold text-foreground">
                {isEditing ? 'Configurações da Pasta' : 'Nova Pasta'}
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

          {/* Body */}
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {tab === 'geral' ? (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Nome da Pasta *</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="ex: MKT - E-mail, Produção de Livros..."
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none shadow-2xs"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground">Cor da Pasta</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {FOLDER_COLORS.map((c) => (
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

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      Colaboradores com acesso à pasta
                    </label>
                    <span className="text-[10px] text-muted-foreground">
                      {selectedMembers.filter((id) => collaborators.some((c) => c.id === id)).length} selecionado(s)
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Quem tem acesso à pasta visualiza todos os projetos e tarefas dentro dela.
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1.5 rounded-lg border border-border/80 bg-background/50">
                    {collaborators.length === 0 ? (
                      <span className="text-[11px] text-muted-foreground p-1">
                        Nenhum colaborador cadastrado no momento.
                      </span>
                    ) : (
                      collaborators.map((u) => {
                        const isSelected = selectedMembers.includes(u.id)
                        const displayName = u.full_name || u.username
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
                              {displayName.charAt(0).toUpperCase()}
                            </span>
                            <span>{displayName}</span>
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
                inheritLabel="Usar status padrão do sistema"
              />
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-border">
              {isEditing && !isCollaborator ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <i className="fa-solid fa-trash text-xs" />
                  <span>Excluir pasta</span>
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
                  {submitting ? 'Salvando...' : isEditing ? 'Salvar Alterações' : 'Criar Pasta'}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Modal de escolha ao excluir pasta */}
      {confirmDeleteOpen && folder && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => !deleting && setConfirmDeleteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 text-rose-500">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10">
                <i className="fa-solid fa-folder-minus text-lg" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Excluir Pasta?</h3>
                <p className="text-xs text-muted-foreground">
                  {folder.name} ({projectCount} {projectCount === 1 ? 'projeto' : 'projetos'})
                </p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              O que deseja fazer com os projetos que estão dentro desta pasta?
            </p>
            <div className="flex flex-col gap-2 pt-2 border-t border-border">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete('move_out')}
                className="w-full rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition text-left cursor-pointer disabled:opacity-60"
              >
                <i className="fa-solid fa-arrow-up-from-bracket mr-2 text-primary" />
                Mover projetos para fora da pasta (manter projetos)
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete('delete_projects')}
                className="w-full rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition text-left cursor-pointer disabled:opacity-60"
              >
                <i className="fa-solid fa-box-archive mr-2" />
                Apagar/arquivar todos os projetos desta pasta
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="w-full rounded-lg px-4 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted transition cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
