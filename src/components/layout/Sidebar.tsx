import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@heroui/react'
import type { Project, ProjectFolder, Task } from '@/types/database'
import { useAuth } from '@/hooks/useAuth'

interface SidebarProps {
  projects: Project[]
  folders?: ProjectFolder[]
  activeProjectId: string | null
  onProjectChange: (projectId: string | null) => void
  onCreateProject: (folderId?: string | null) => void
  onEditProject?: (project: Project) => void
  onCreateFolder?: () => void
  onEditFolder?: (folder: ProjectFolder) => void
  onMoveProjectToFolder?: (projectId: string, folderId: string | null) => void
  onOpenArchivedProjects?: () => void
  onOpenTrash?: () => void
  showAllTasks: boolean
  onShowAllChange: (show: boolean) => void
  hideDoneTasks?: boolean
  onHideDoneChange?: (hide: boolean) => void
  tasks?: Task[]
  onOpenAi?: () => void
  activeTab?: 'tasks' | 'links' | 'documents' | 'vendors'
  onSelectTab?: (tab: 'tasks' | 'links' | 'documents' | 'vendors') => void
  searchQuery?: string
  onSearchChange?: (query: string) => void
}

export default function Sidebar({
  projects,
  folders = [],
  activeProjectId,
  onProjectChange,
  onCreateProject,
  onEditProject,
  onCreateFolder,
  onEditFolder,
  onMoveProjectToFolder,
  onOpenArchivedProjects,
  onOpenTrash,
  showAllTasks,
  onShowAllChange,
  hideDoneTasks = false,
  onHideDoneChange,
  tasks = [],
  onOpenAi,
  activeTab = 'tasks',
  onSelectTab,
  searchQuery = '',
  onSearchChange,
}: SidebarProps) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isCollaborator = user?.role === 'collaborator'
  const [collapsed, setCollapsed] = useState(false)
  const [draggingProject, setDraggingProject] = useState<{ id: string; folderId: string | null } | null>(null)
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null)

  const folderStorageKey = user ? `hub:folders-expanded:${user.id}` : 'hub:folders-expanded'
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(folderStorageKey)
      if (raw) return new Set(JSON.parse(raw) as string[])
    } catch { /* ignore */ }
    return new Set()
  })

  useEffect(() => {
    try {
      localStorage.setItem(folderStorageKey, JSON.stringify([...expandedFolders]))
    } catch { /* ignore */ }
  }, [expandedFolders, folderStorageKey])

  function toggleFolder(folderId: string) {
    setExpandedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      return next
    })
  }

  // Calculate task counts per project
  const taskCounts = projects.reduce<Record<string, number>>((acc, proj) => {
    acc[proj.id] = tasks.filter(
      (t) => t.project_id === proj.id && t.status !== 'done',
    ).length
    return acc
  }, {})

  const totalActiveTasks = tasks.filter((t) => t.status !== 'done').length
  const folderIdsSet = new Set(folders.map((f) => f.id))
  const looseProjects = projects.filter((p) => !p.folder_id || !folderIdsSet.has(p.folder_id))

  if (collapsed) {
    return (
      <aside className="flex h-full w-16 shrink-0 flex-col items-center border-r border-border bg-card/95 py-3 shadow-xs backdrop-blur transition-all duration-300 select-none">
        {/* Logo Icon */}
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          title="Editora Luz Negra"
          className="mb-3 flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition hover:scale-105"
        >
          <img
            src="/logo.svg"
            alt="Logo"
            className="size-5 brightness-0 invert"
          />
        </button>

        {/* Expand Button */}
        <Button
          variant="ghost"
          isIconOnly
          size="sm"
          onPress={() => setCollapsed(false)}
          aria-label="Expandir menu lateral"
          className="mb-2 h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <i className="fa-solid fa-angles-right text-xs" />
        </Button>

        <div className="my-1 h-px w-8 bg-border" />

        {/* Quick Project Icons */}
        <div className="flex flex-1 flex-col items-center gap-2 overflow-y-auto py-2">
          <button
            type="button"
            onClick={() => onProjectChange(null)}
            title={`Todos os Projetos (${totalActiveTasks} tarefas)`}
            className={`flex size-8 items-center justify-center rounded-lg text-xs font-semibold transition ${
              activeProjectId === null
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <i className="fa-solid fa-layer-group text-xs" />
          </button>

          {projects.map((project) => {
            const isActive = activeProjectId === project.id
            return (
              <button
                key={project.id}
                type="button"
                onClick={() => onProjectChange(project.id)}
                title={`${project.name} (${taskCounts[project.id] ?? 0} tarefas)`}
                className={`group relative flex size-8 items-center justify-center rounded-lg transition ${
                  isActive
                    ? 'ring-2 ring-primary ring-offset-2 ring-offset-background'
                    : 'hover:bg-muted'
                }`}
              >
                <span
                  className="size-3 rounded-full shadow-2xs transition group-hover:scale-110"
                  style={{ backgroundColor: project.color || '#7b68ee' }}
                />
              </button>
            )
          })}
        </div>

        {/* Bottom Actions */}
        <div className="flex flex-col items-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => onSelectTab?.('tasks')}
            title="Tarefas"
            className={`flex size-8 items-center justify-center rounded-lg text-xs transition ${
              activeTab === 'tasks'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <i className="fa-solid fa-list-check text-xs" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTab?.('links')}
            title="Links Úteis"
            className={`flex size-8 items-center justify-center rounded-lg text-xs transition ${
              activeTab === 'links'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <i className="fa-solid fa-link text-xs" />
          </button>

          {!isCollaborator && (
            <>
              <button
                type="button"
                onClick={() => onSelectTab?.('documents')}
                title="Central de Documentos"
                className={`flex size-8 items-center justify-center rounded-lg text-xs transition ${
                  activeTab === 'documents'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <i className="fa-solid fa-folder-open text-xs" />
              </button>

              <button
                type="button"
                onClick={() => onSelectTab?.('vendors')}
                title="Fornecedores / Colaboradores"
                className={`flex size-8 items-center justify-center rounded-lg text-xs transition ${
                  activeTab === 'vendors'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <i className="fa-solid fa-user-group text-xs" />
              </button>
            </>
          )}

          {onOpenTrash && (
            <button
              type="button"
              onClick={onOpenTrash}
              title="Lixeira de Tarefas"
              className="flex size-8 items-center justify-center rounded-lg text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
            >
              <i className="fa-solid fa-trash-can text-xs" />
            </button>
          )}

          <div className="my-1 h-px w-8 bg-border" />

          {onOpenAi && (
            <button
              type="button"
              onClick={onOpenAi}
              title="Assistente IA (Lorde Camarão)"
              className="flex size-8 items-center justify-center rounded-lg text-foreground hover:bg-primary/10 transition text-sm cursor-pointer"
            >
              <span>🦐</span>
            </button>
          )}
        </div>
      </aside>
    )
  }

  const displayName = user?.full_name || user?.username || 'Usuário'
  const initial = (user?.full_name?.[0] || user?.username?.[0] || 'U').toUpperCase()

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-border bg-card/95 shadow-xs backdrop-blur transition-all duration-300 select-none">
      {/* Workspace Header */}
      <div className="flex h-14 items-center justify-between border-b border-border px-3">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="flex min-w-0 items-center gap-2 text-left transition hover:opacity-85"
        >
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <img
              src="/logo.svg"
              alt="Logo"
              className="size-4.5 brightness-0 invert"
            />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-foreground">
              Editora Luz Negra
            </div>
            <div className="text-[10px] text-muted-foreground">Hub de Tarefas</div>
          </div>
        </button>

        <Button
          variant="ghost"
          isIconOnly
          size="sm"
          onPress={() => setCollapsed(true)}
          aria-label="Recolher menu lateral"
          className="h-7 w-7 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <i className="fa-solid fa-angles-left text-xs" />
        </Button>
      </div>

      {/* Global Task Search Input */}
      <div className="p-2 pb-1">
        <div className="relative flex items-center">
          <i className="fa-solid fa-magnifying-glass absolute left-2.5 text-[11px] text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar tarefas, tags, pedidos..."
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            className="w-full rounded-md border border-border bg-background py-1 pl-7 pr-6 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange?.('')}
              title="Limpar busca"
              className="absolute right-1.5 flex size-4 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <i className="fa-solid fa-xmark text-[10px]" />
            </button>
          )}
        </div>
      </div>

      {/* Main Navigation Items */}
      <div className="px-2 py-0.5 space-y-1 text-xs">
        {!isCollaborator && (
          <button
            type="button"
            onClick={() => onShowAllChange(!showAllTasks)}
            title={
              !showAllTasks
                ? 'Exibindo apenas tarefas atribuídas a você. Clique para ver todas as tarefas.'
                : 'Exibindo todas as tarefas do projeto. Clique para filtrar apenas as suas.'
            }
            className="flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium transition text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <i
                className={`fa-solid ${
                  !showAllTasks ? 'fa-user text-muted-foreground' : 'fa-users text-muted-foreground'
                } text-[11px]`}
              />
              <span className="text-xs">
                Tarefas: <span className="font-semibold text-foreground">{!showAllTasks ? 'Minhas' : 'Todas'}</span>
              </span>
            </span>
            <i className="fa-solid fa-arrow-right-arrow-left text-[10px] text-muted-foreground/50 transition-transform group-hover:text-muted-foreground" />
          </button>
        )}

        {onHideDoneChange && (
          <button
            type="button"
            onClick={() => onHideDoneChange(!hideDoneTasks)}
            title={
              hideDoneTasks
                ? 'Tarefas concluídas estão ocultas. Clique para exibir.'
                : 'Tarefas concluídas estão visíveis. Clique para ocultar.'
            }
            className="flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium transition text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <i
                className={`fa-solid ${
                  hideDoneTasks ? 'fa-eye-slash text-amber-500/80' : 'fa-circle-check text-emerald-500'
                } text-[11px]`}
              />
              <span className="text-xs">
                Concluídas: <span className="font-semibold text-foreground">{hideDoneTasks ? 'Ocultas' : 'Exibidas'}</span>
              </span>
            </span>
            <i
              className={`fa-solid fa-toggle-${
                hideDoneTasks ? 'off text-muted-foreground/50' : 'on text-emerald-500'
              } text-xs transition-colors`}
            />
          </button>
        )}
      </div>

      <div className="my-1 mx-2 h-px bg-border/80" />

      {/* Spaces / Projects Section */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2">
        <div className="flex items-center justify-between px-1 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <span>Espaços / Projetos</span>
          {!isCollaborator && (
            <div className="flex items-center gap-0.5">
              {onCreateFolder && (
                <button
                  type="button"
                  onClick={onCreateFolder}
                  title="Nova Pasta"
                  className="flex size-5 items-center justify-center rounded hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <i className="fa-solid fa-folder-plus text-[11px]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onCreateProject(null)}
                title="Novo Projeto"
                className="flex size-5 items-center justify-center rounded hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <i className="fa-solid fa-plus text-xs" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto py-1 text-xs">
          {/* All Projects Item (também aceita soltar projeto para tirar da pasta) */}
          <button
            type="button"
            onClick={() => onProjectChange(null)}
            onDragOver={(e) => {
              if (!draggingProject?.folderId) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (dragOverTarget !== '__root__') setDragOverTarget('__root__')
            }}
            onDragLeave={() => {
              if (dragOverTarget === '__root__') setDragOverTarget(null)
            }}
            onDrop={(e) => {
              setDragOverTarget(null)
              const pid = e.dataTransfer.getData('application/x-hub-project') || draggingProject?.id
              if (!pid || !draggingProject?.folderId) return
              e.preventDefault()
              setDraggingProject(null)
              onMoveProjectToFolder?.(pid, null)
            }}
            className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium transition ${
              dragOverTarget === '__root__'
                ? 'ring-2 ring-primary bg-primary/10 text-primary'
                : activeProjectId === null && !searchQuery.trim()
                  ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <i className="fa-solid fa-layer-group text-xs text-muted-foreground" />
              <span className="truncate">Todos os projetos</span>
            </span>
            <span className="text-[10px] text-muted-foreground font-semibold">
              {totalActiveTasks}
            </span>
          </button>

          {/* Pastas */}
          {folders.map((folder) => {
            const folderProjects = projects.filter((p) => p.folder_id === folder.id)
            const isExpanded = expandedFolders.has(folder.id)
            const folderCount = folderProjects.reduce(
              (sum, p) => sum + (taskCounts[p.id] ?? 0),
              0,
            )

            return (
              <div
                key={folder.id}
                onDragOver={(e) => {
                  if (!draggingProject || draggingProject.folderId === folder.id) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (dragOverTarget !== folder.id) setDragOverTarget(folder.id)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverTarget === folder.id) {
                    setDragOverTarget(null)
                  }
                }}
                onDrop={(e) => {
                  setDragOverTarget(null)
                  const pid = e.dataTransfer.getData('application/x-hub-project') || draggingProject?.id
                  if (!pid || draggingProject?.folderId === folder.id) return
                  e.preventDefault()
                  setDraggingProject(null)
                  setExpandedFolders((prev) => new Set([...prev, folder.id]))
                  onMoveProjectToFolder?.(pid, folder.id)
                }}
                className={`space-y-0.5 rounded-lg transition ${
                  dragOverTarget === folder.id ? 'ring-2 ring-primary bg-primary/10' : ''
                }`}
              >
                <div
                  onClick={() => toggleFolder(folder.id)}
                  className="group flex w-full items-center justify-between rounded-lg px-2 py-1.5 font-semibold text-foreground/85 hover:bg-muted cursor-pointer transition"
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <i
                      className={`fa-solid ${
                        isExpanded ? 'fa-chevron-down' : 'fa-chevron-right'
                      } text-[9px] text-muted-foreground w-2.5`}
                    />
                    <i
                      className={`fa-solid ${
                        isExpanded ? 'fa-folder-open' : 'fa-folder'
                      } text-xs shrink-0`}
                      style={{ color: folder.color || '#7b68ee' }}
                    />
                    <span className="truncate">{folder.name}</span>
                  </span>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {!isCollaborator && (
                      <>
                        <button
                          type="button"
                          title={`Novo projeto em "${folder.name}"`}
                          onClick={(e) => {
                            e.stopPropagation()
                            setExpandedFolders((prev) => new Set([...prev, folder.id]))
                            onCreateProject(folder.id)
                          }}
                          className="opacity-0 group-hover:opacity-100 flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground transition cursor-pointer"
                        >
                          <i className="fa-solid fa-plus text-[9px]" />
                        </button>
                        {onEditFolder && (
                          <button
                            type="button"
                            title={`Configurar pasta "${folder.name}"`}
                            onClick={(e) => {
                              e.stopPropagation()
                              onEditFolder(folder)
                            }}
                            className="opacity-0 group-hover:opacity-100 flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground transition cursor-pointer"
                          >
                            <i className="fa-solid fa-gear text-[10px]" />
                          </button>
                        )}
                      </>
                    )}
                    {folderCount > 0 && (
                      <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-semibold text-muted-foreground">
                        {folderCount}
                      </span>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="ml-3 border-l border-border/70 pl-1.5 space-y-0.5">
                    {folderProjects.length === 0 ? (
                      <div className="px-2 py-1 text-[11px] italic text-muted-foreground/60">
                        Pasta vazia
                      </div>
                    ) : (
                      folderProjects.map((project) => {
                        const isActive = activeProjectId === project.id && !searchQuery.trim()
                        const count = taskCounts[project.id] ?? 0
                        return (
                          <div
                            key={project.id}
                            draggable={!isCollaborator}
                            onDragStart={(e) => {
                              if (isCollaborator) return
                              e.dataTransfer.setData('application/x-hub-project', project.id)
                              e.dataTransfer.effectAllowed = 'move'
                              setDraggingProject({ id: project.id, folderId: folder.id })
                            }}
                            onDragEnd={() => {
                              setDraggingProject(null)
                              setDragOverTarget(null)
                            }}
                            className={`group flex w-full items-center justify-between rounded-lg px-2 py-1.5 font-medium transition cursor-pointer ${
                              isActive
                                ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
                                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                            } ${draggingProject?.id === project.id ? 'opacity-50' : ''}`}
                            onClick={() => onProjectChange(project.id)}
                          >
                            <span className="flex min-w-0 items-center gap-2 truncate">
                              <span
                                className="size-2.5 shrink-0 rounded-full shadow-2xs"
                                style={{ backgroundColor: project.color || '#7b68ee' }}
                              />
                              <span className="truncate">{project.name}</span>
                            </span>

                            <div className="flex items-center gap-1">
                              {onEditProject && !isCollaborator && (
                                <button
                                  type="button"
                                  title={`Editar projeto "${project.name}"`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onEditProject(project)
                                  }}
                                  className="opacity-0 group-hover:opacity-100 flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground transition cursor-pointer"
                                >
                                  <i className="fa-solid fa-gear text-[10px]" />
                                </button>
                              )}
                              {count > 0 && (
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                                    isActive
                                      ? 'bg-primary text-primary-foreground'
                                      : 'bg-muted text-muted-foreground'
                                  }`}
                                >
                                  {count}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {/* Zona de drop para remover projeto da pasta */}
          {draggingProject?.folderId && (
            <div
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dragOverTarget !== '__root__') setDragOverTarget('__root__')
              }}
              onDragLeave={() => {
                if (dragOverTarget === '__root__') setDragOverTarget(null)
              }}
              onDrop={(e) => {
                setDragOverTarget(null)
                const pid = e.dataTransfer.getData('application/x-hub-project') || draggingProject.id
                e.preventDefault()
                setDraggingProject(null)
                onMoveProjectToFolder?.(pid, null)
              }}
              className={`my-1 flex items-center justify-center gap-1.5 rounded-lg border border-dashed px-2 py-2 text-[11px] font-semibold transition ${
                dragOverTarget === '__root__'
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border text-muted-foreground'
              }`}
            >
              <i className="fa-solid fa-arrow-up-from-bracket text-[10px]" />
              <span>Solte aqui para tirar da pasta</span>
            </div>
          )}

          {/* Projetos soltos (fora de pastas) */}
          {projects.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground">
              Nenhum projeto.
            </div>
          ) : (
            looseProjects.map((project) => {
              const isActive = activeProjectId === project.id && !searchQuery.trim()
              const count = taskCounts[project.id] ?? 0
              return (
                <div
                  key={project.id}
                  draggable={!isCollaborator}
                  onDragStart={(e) => {
                    if (isCollaborator) return
                    e.dataTransfer.setData('application/x-hub-project', project.id)
                    e.dataTransfer.effectAllowed = 'move'
                    setDraggingProject({ id: project.id, folderId: null })
                  }}
                  onDragEnd={() => {
                    setDraggingProject(null)
                    setDragOverTarget(null)
                  }}
                  className={`group flex w-full items-center justify-between rounded-lg px-2 py-1.5 font-medium transition cursor-pointer ${
                    isActive
                      ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  } ${draggingProject?.id === project.id ? 'opacity-50' : ''}`}
                  onClick={() => onProjectChange(project.id)}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <span
                      className="size-2.5 shrink-0 rounded-full shadow-2xs"
                      style={{ backgroundColor: project.color || '#7b68ee' }}
                    />
                    <span className="truncate">{project.name}</span>
                  </span>

                  <div className="flex items-center gap-1">
                    {onEditProject && !isCollaborator && (
                      <button
                        type="button"
                        title={`Editar projeto "${project.name}"`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onEditProject(project)
                        }}
                        className="opacity-0 group-hover:opacity-100 flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground transition cursor-pointer"
                      >
                        <i className="fa-solid fa-gear text-[10px]" />
                      </button>
                    )}
                    {count > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                          isActive
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </div>
                </div>
              )
            })
          )}

          {/* Create New Project Shortcut */}
          {!isCollaborator && (
            <button
              type="button"
              onClick={() => onCreateProject(null)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-primary/5 hover:text-primary cursor-pointer"
            >
              <i className="fa-solid fa-plus text-xs" />
              <span>Novo projeto...</span>
            </button>
          )}

          {/* Archived Projects Button (apenas membros internos e admin) */}
          {!isCollaborator && onOpenArchivedProjects && (
            <button
              type="button"
              onClick={onOpenArchivedProjects}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground/80 transition hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <i className="fa-solid fa-box-archive text-xs" />
              <span>Projetos arquivados</span>
            </button>
          )}

          {/* Lixeira de Tarefas */}
          {onOpenTrash && (
            <button
              type="button"
              onClick={onOpenTrash}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground/80 transition hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <i className="fa-solid fa-trash-can text-xs" />
              <span>Lixeira</span>
            </button>
          )}
        </div>
      </div>

      {/* Navegação Rápida: Tarefas, Links Úteis, Documentos e Fornecedores */}
      <div className="border-t border-border px-2 py-1.5 space-y-0.5">
        <button
          type="button"
          onClick={() => onSelectTab?.('tasks')}
          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium transition cursor-pointer ${
            activeTab === 'tasks'
              ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <span className="flex items-center gap-2">
            <i className="fa-solid fa-list-check text-xs" />
            <span>Tarefas</span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab?.('links')}
          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium transition cursor-pointer ${
            activeTab === 'links'
              ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          }`}
        >
          <span className="flex items-center gap-2">
            <i className="fa-solid fa-link text-xs" />
            <span>Links Úteis</span>
          </span>
        </button>

        {!isCollaborator && (
          <>
            <button
              type="button"
              onClick={() => onSelectTab?.('documents')}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium transition cursor-pointer ${
                activeTab === 'documents'
                  ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span className="flex items-center gap-2">
                <i className="fa-solid fa-folder-open text-xs" />
                <span>Documentos</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab?.('vendors')}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium transition cursor-pointer ${
                activeTab === 'vendors'
                  ? 'bg-primary/15 font-semibold text-primary shadow-2xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span className="flex items-center gap-2">
                <i className="fa-solid fa-user-group text-xs" />
                <span>Fornecedores</span>
              </span>
            </button>
          </>
        )}
      </div>

      {/* AI Assistant Button right above user name */}
      {onOpenAi && (
        <div className="border-t border-border p-2 pb-1">
          <button
            type="button"
            onClick={onOpenAi}
            title="Abrir Lorde Camarão"
            className="group flex w-full items-center gap-2.5 rounded-md border border-border/70 bg-muted/40 p-2 text-xs font-semibold text-foreground transition hover:bg-muted hover:border-border cursor-pointer shadow-2xs"
          >
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-background border border-border/60 text-xs shadow-2xs">
              <span>🦐</span>
            </div>
            <div className="flex flex-1 items-center justify-between min-w-0">
              <span className="truncate font-bold text-foreground">Lorde Camarão</span>
              <span className="text-[9px] font-semibold text-muted-foreground bg-background px-1.5 py-0.5 rounded border border-border/60">
                Assistente IA
              </span>
            </div>
          </button>
        </div>
      )}

      {/* User info at bottom */}
      <div className="p-2 pt-1">
        <div className="flex items-center justify-between rounded-md bg-muted/40 p-1.5 border border-border/50">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-[11px] text-primary-foreground shadow-2xs">
              {initial}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-foreground">
                {displayName}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                @{user?.username}
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
