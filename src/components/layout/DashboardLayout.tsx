import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { usePreferences } from '@/hooks/usePreferences'
import { useTasks } from '@/hooks/useTasks'
import { listProjects, updateProject } from '@/lib/api/projects'
import { listFolders } from '@/lib/api/folders'
import {
  addViewToLayout,
  loadLayout,
  loadPresets,
  removeViewFromLayout,
  saveLayout,
  savePresets,
  singleViewInLayout,
  type LayoutState,
  type SavedPreset,
} from '@/lib/layout'
import type { DefaultView, Project, ProjectFolder } from '@/types/database'
import TopBar from '@/components/layout/TopBar'
import Sidebar from '@/components/layout/Sidebar'
import TaskWorkspace from '@/components/tasks/TaskWorkspace'
import LinksView from '@/components/links/LinksView'
import DocumentsView from '@/components/documents/DocumentsView'
import VendorsView from '@/components/vendors/VendorsView'
import ProjectModal from '@/components/projects/ProjectModal'
import FolderModal from '@/components/projects/FolderModal'
import AIAssistantModal from '@/components/ai/AIAssistantModal'
import NewTaskModal, { type NewTaskInput } from '@/components/tasks/NewTaskModal'
import UserManagementDrawer from '@/components/admin/UserManagementDrawer'
import ProfileDrawer from '@/components/profile/ProfileDrawer'
import ArchivedProjectsModal from '@/components/projects/ArchivedProjectsModal'
import TrashModal from '@/components/tasks/TrashModal'
import { toast } from '@heroui/react'
import type { Json } from '@/types/database'

interface DashboardLayoutProps {
  children?: ReactNode
  initialTaskId?: string
  defaultTab?: 'tasks' | 'links' | 'documents' | 'vendors'
}

export default function DashboardLayout({
  children,
  initialTaskId,
  defaultTab,
}: DashboardLayoutProps) {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { preferences, setView, setProject, setShowAll, setHideDone } = usePreferences()
  const queryClient = useQueryClient()
  const [projectModalOpen, setProjectModalOpen] = useState(false)
  const [projectModalTab, setProjectModalTab] = useState<'geral' | 'kanban'>('geral')
  const [projectDefaultFolderId, setProjectDefaultFolderId] = useState<string | null>(null)
  const [folderModalOpen, setFolderModalOpen] = useState(false)
  const [editingFolder, setEditingFolder] = useState<ProjectFolder | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [archivedModalOpen, setArchivedModalOpen] = useState(false)
  const [trashModalOpen, setTrashModalOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [aiModalOpen, setAiModalOpen] = useState(false)
  const [createTaskOpen, setCreateTaskOpen] = useState(false)
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false)
  const [usersDrawerOpen, setUsersDrawerOpen] = useState(false)

  // Determina aba ativa baseada na rota ou propriedade
  const currentTab: 'tasks' | 'links' | 'documents' | 'vendors' =
    defaultTab ||
    (location.pathname.includes('/links')
      ? 'links'
      : location.pathname.includes('/documentos')
        ? 'documents'
        : location.pathname.includes('/fornecedores')
          ? 'vendors'
          : 'tasks')

  const [activeTab, setActiveTab] = useState<'tasks' | 'links' | 'documents' | 'vendors'>(
    currentTab,
  )

  const isCollaborator = user?.role === 'collaborator'

  useEffect(() => {
    if (isCollaborator && (currentTab === 'documents' || currentTab === 'vendors')) {
      navigate('/dashboard', { replace: true })
      setActiveTab('tasks')
    } else {
      setActiveTab(currentTab)
    }
  }, [currentTab, isCollaborator, navigate])

  function handleSelectTab(tab: 'tasks' | 'links' | 'documents' | 'vendors') {
    if (isCollaborator && (tab === 'documents' || tab === 'vendors')) {
      return
    }
    setActiveTab(tab)
    if (tab === 'tasks') {
      navigate('/dashboard')
    } else if (tab === 'links') {
      navigate('/dashboard/links')
    } else if (tab === 'documents') {
      navigate('/dashboard/documentos')
    } else {
      navigate('/dashboard/fornecedores')
    }
  }

  const [layout, setLayout] = useState<LayoutState>(() => loadLayout())
  const [presets, setPresets] = useState<SavedPreset[]>(() => loadPresets())

  const tasksApi = useTasks(preferences?.show_all_tasks ?? false)

  useEffect(() => {
    function handleOpenUsers() {
      setUsersDrawerOpen(true)
    }
    function handleOpenProfile() {
      setProfileDrawerOpen(true)
    }
    window.addEventListener('hub:open-users-drawer', handleOpenUsers)
    window.addEventListener('hub:open-profile-drawer', handleOpenProfile)
    return () => {
      window.removeEventListener('hub:open-users-drawer', handleOpenUsers)
      window.removeEventListener('hub:open-profile-drawer', handleOpenProfile)
    }
  }, [])

  useEffect(() => {
    saveLayout(layout)
  }, [layout])

  useEffect(() => {
    savePresets(presets)
  }, [presets])

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: listProjects,
    enabled: !!user,
  })

  const { data: folders = [] } = useQuery({
    queryKey: ['folders'],
    queryFn: listFolders,
    enabled: !!user,
  })

  useEffect(() => {
    function handleEditProjectKanban(e: Event) {
      const pid = (e as CustomEvent<{ projectId: string }>).detail?.projectId
      const proj = projects.find((p) => p.id === pid)
      if (!proj) return
      setEditingProject(proj)
      setProjectDefaultFolderId(proj.folder_id ?? null)
      setProjectModalTab('kanban')
      setProjectModalOpen(true)
    }
    window.addEventListener('hub:edit-project-kanban', handleEditProjectKanban)
    return () => {
      window.removeEventListener('hub:edit-project-kanban', handleEditProjectKanban)
    }
  }, [projects])

  function handleProjectChange(projectId: string | null) {
    setSearchQuery('')
    setProject(projectId)
    if (activeTab !== 'tasks') {
      handleSelectTab('tasks')
    }
  }

  function handleProjectSaved(project: Project) {
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
    setProject(project.id)
    if (activeTab !== 'tasks') {
      handleSelectTab('tasks')
    }
    setEditingProject(null)
  }

  function handleProjectDeleted(projectId: string) {
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
    if (preferences?.active_project_id === projectId) {
      setProject(null)
    }
    setEditingProject(null)
  }

  async function handleMoveProjectToFolder(projectId: string, folderId: string | null) {
    try {
      await updateProject({ id: projectId, folder_id: folderId })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      toast.success(
        folderId
          ? 'Projeto movido para a pasta.'
          : 'Projeto movido para fora da pasta.',
      )
    } catch (err) {
      toast.danger(
        err instanceof Error ? err.message : 'Erro ao mover projeto.',
      )
    }
  }

  function handleViewClick(view: DefaultView) {
    setLayout(singleViewInLayout(layout, view))
    setView(view)
  }

  function handleViewHold(view: DefaultView) {
    const next = layout.views.includes(view)
      ? removeViewFromLayout(layout, view)
      : addViewToLayout(layout, view)
    setLayout(next)
  }

  function handleApplyPreset(scheme: LayoutState) {
    setLayout(scheme)
    setView(scheme.views[0] ?? 'gantt')
  }

  function handleSavePreset(name: string) {
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `p-${Date.now()}`
    setPresets((prev) => [...prev, { id, name, scheme: layout }])
  }

  function handleDeletePreset(id: string) {
    setPresets((prev) => prev.filter((p) => p.id !== id))
  }

  async function handleCreateNewTask(input: NewTaskInput) {
    try {
      const parent = await tasksApi.createTask({
        title: input.title,
        project_id: input.project_id,
        status: input.status,
        priority: input.priority,
        assigned_to: input.assigned_to,
        assignees: input.assignees.length > 0 ? input.assignees : null,
        start_date: input.start_date,
        due_date: input.due_date,
        estimated_hours: input.estimated_hours,
        description: input.description as unknown as Json,
        categories: input.categories.length > 0 ? input.categories : null,
      })

      for (const subtask of input.subtasks) {
        const subtaskTitle =
          typeof subtask === 'string' ? subtask : subtask.title
        const subtaskDueDate =
          typeof subtask === 'string' ? null : (subtask.due_date ?? null)
        await tasksApi.createTask({
          title: subtaskTitle,
          project_id: input.project_id,
          parent_id: parent.id,
          status: input.status,
          assigned_to: input.assigned_to,
          assignees: input.assignees.length > 0 ? input.assignees : null,
          due_date: subtaskDueDate,
        })
      }

      toast.success(
        input.subtasks.length > 0
          ? `Tarefa e ${input.subtasks.length} subtarefa(s) criadas.`
          : 'Tarefa criada.',
      )
      setCreateTaskOpen(false)
    } catch (err) {
      toast.danger(
        err instanceof Error ? err.message : 'Erro ao criar tarefa.',
      )
    }
  }

  if (!user) return null

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      {/* ClickUp-style Left Sidebar */}
      <Sidebar
        projects={projects}
        folders={folders}
        activeProjectId={preferences?.active_project_id ?? null}
        onProjectChange={handleProjectChange}
        onCreateProject={(folderId = null) => {
          setEditingProject(null)
          setProjectDefaultFolderId(folderId)
          setProjectModalOpen(true)
        }}
        onEditProject={(p) => {
          setEditingProject(p)
          setProjectDefaultFolderId(p.folder_id ?? null)
          setProjectModalOpen(true)
        }}
        onCreateFolder={() => {
          setEditingFolder(null)
          setFolderModalOpen(true)
        }}
        onEditFolder={(f) => {
          setEditingFolder(f)
          setFolderModalOpen(true)
        }}
        onMoveProjectToFolder={handleMoveProjectToFolder}
        onOpenArchivedProjects={() => {
          if (isCollaborator) return
          setArchivedModalOpen(true)
        }}
        onOpenTrash={() => setTrashModalOpen(true)}
        showAllTasks={preferences?.show_all_tasks ?? false}
        onShowAllChange={setShowAll}
        hideDoneTasks={preferences?.hide_done_tasks ?? false}
        onHideDoneChange={setHideDone}
        tasks={tasksApi.tasks}
        onOpenAi={() => setAiModalOpen(true)}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q)
          if (q.trim() && activeTab !== 'tasks') {
            handleSelectTab('tasks')
          }
        }}
      />

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col h-full overflow-hidden">
        {activeTab === 'links' ? (
          <LinksView />
        ) : activeTab === 'documents' ? (
          <DocumentsView />
        ) : activeTab === 'vendors' ? (
          <VendorsView />
        ) : (
          <>
            <TopBar
              projects={projects}
              activeProjectId={preferences?.active_project_id ?? null}
              layout={layout}
              onViewClick={handleViewClick}
              onViewHold={handleViewHold}
              presets={presets}
              onApplyPreset={handleApplyPreset}
              onSavePreset={handleSavePreset}
              onDeletePreset={handleDeletePreset}
              onOpenNewTask={() => setCreateTaskOpen(true)}
              hideDoneTasks={preferences?.hide_done_tasks ?? false}
              onHideDoneChange={setHideDone}
              searchQuery={searchQuery}
              onClearSearch={() => setSearchQuery('')}
            />

            <main className="flex-1 min-h-0 overflow-hidden">
              {children ?? (
                <TaskWorkspace
                  initialTaskId={initialTaskId}
                  projects={projects}
                  folders={folders}
                  searchQuery={searchQuery}
                  showAllTasks={preferences?.show_all_tasks ?? false}
                  hideDoneTasks={preferences?.hide_done_tasks ?? false}
                  layout={layout}
                  onLayoutChange={setLayout}
                />
              )}
            </main>
          </>
        )}
      </div>

      <ProjectModal
        open={projectModalOpen}
        onOpenChange={(open) => {
          setProjectModalOpen(open)
          if (!open) {
            setEditingProject(null)
            setProjectDefaultFolderId(null)
            setProjectModalTab('geral')
          }
        }}
        project={editingProject}
        folders={folders}
        defaultFolderId={projectDefaultFolderId}
        initialTab={projectModalTab}
        onSaved={handleProjectSaved}
        onDeleted={handleProjectDeleted}
      />

      <FolderModal
        open={folderModalOpen}
        onOpenChange={(open) => {
          setFolderModalOpen(open)
          if (!open) setEditingFolder(null)
        }}
        folder={editingFolder}
        projectCount={
          editingFolder
            ? projects.filter((p) => p.folder_id === editingFolder.id).length
            : 0
        }
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ['folders'] })
          void queryClient.invalidateQueries({ queryKey: ['projects'] })
          setEditingFolder(null)
        }}
        onDeleted={() => {
          void queryClient.invalidateQueries({ queryKey: ['folders'] })
          void queryClient.invalidateQueries({ queryKey: ['projects'] })
          setEditingFolder(null)
        }}
      />

      <ArchivedProjectsModal
        open={archivedModalOpen}
        onOpenChange={setArchivedModalOpen}
        onRestored={(p) => {
          setProject(p.id)
        }}
      />

      <TrashModal
        open={trashModalOpen}
        onOpenChange={setTrashModalOpen}
        projects={projects}
      />

      <NewTaskModal
        open={createTaskOpen}
        onOpenChange={setCreateTaskOpen}
        projects={projects}
        folders={folders}
        initialProjectId={preferences?.active_project_id ?? null}
        currentUserId={user.id}
        onCreate={handleCreateNewTask}
      />

      <AIAssistantModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        projectId={preferences?.active_project_id ?? null}
        projectName={
          projects.find((p) => p.id === preferences?.active_project_id)?.name
        }
      />

      <UserManagementDrawer
        open={usersDrawerOpen}
        onOpenChange={setUsersDrawerOpen}
      />

      <ProfileDrawer
        open={profileDrawerOpen}
        onOpenChange={setProfileDrawerOpen}
      />
    </div>
  )
}