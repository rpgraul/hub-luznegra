export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type BuiltInTaskStatus = 'uncertain' | 'backlog' | 'todo' | 'in_progress' | 'review' | 'financing' | 'funded' | 'done'
export type TaskStatus = string
export type KanbanStatusConfig = {
  id: string
  label: string
  color: string
}
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'
export type PosVendaCategoria = 'extravio' | 'avaria' | 'atraso' | 'duvida' | 'desenvolvimento' | 'proposta_jogo' | 'outro'
export type PosVendaUrgencia = 'baixa' | 'media' | 'alta'
export type StatusCorreios = 'pendente' | 'chamado_aberto' | 'resolvido'
export type UserRole = 'admin' | 'member' | 'collaborator'
export type NotificationType = 'task_assigned' | 'due_date_reminder' | 'mention'
export type DefaultView = 'gantt' | 'kanban' | 'lista' | 'calendario'

export type Profile = {
  id: string
  username: string
  full_name: string | null
  avatar_url: string | null
  role: UserRole
  ferias_inicio: string | null
  ferias_fim: string | null
  is_active: boolean
  created_at: string
}

export type UserPreferences = {
  user_id: string
  default_view: DefaultView
  active_project_id: string | null
  show_all_tasks: boolean
  hide_done_tasks?: boolean
  updated_at: string
}

export type ProjectFolder = {
  id: string
  name: string
  color: string
  kanban_statuses: KanbanStatusConfig[] | null
  owner_id: string | null
  order_index: number
  created_at: string
}

export type FolderMember = {
  id: string
  folder_id: string
  user_id: string
  created_at: string
}

export type Project = {
  id: string
  name: string
  description: string | null
  color: string
  owner_id: string | null
  folder_id?: string | null
  kanban_statuses?: KanbanStatusConfig[] | null
  archived: boolean
  created_at: string
}

export type ProjectMember = {
  id: string
  project_id: string
  user_id: string
  created_at: string
}

export type Task = {
  id: string
  title: string
  description: Json | null
  project_id: string | null
  parent_id: string | null
  status: TaskStatus
  priority: TaskPriority
  start_date: string | null
  due_date: string | null
  estimated_hours: number | null
  actual_hours: number | null
  order_index: number
  assigned_to: string | null
  assignees?: string[] | null
  created_by: string | null
  tags?: string[] | null
  categories?: string[] | null
  email_remetente?: string | null
  assunto_email?: string | null
  categoria?: PosVendaCategoria | null
  codigo_rastreio?: string | null
  codigo_pedido?: string | null
  nome_cliente?: string | null
  urgencia?: PosVendaUrgencia | null
  precisa_abrir_pi_correios?: boolean
  status_correios?: StatusCorreios | null
  resumo_ia?: string | null
  gmail_thread_id?: string | null
  deleted_at?: string | null
  created_at: string
  updated_at: string
}

export type TaskComment = {
  id: string
  task_id: string
  author_id: string
  content: string
  created_at: string
}

export type Notification = {
  id: string
  user_id: string
  type: NotificationType
  content: string
  link: string | null
  read: boolean
  created_at: string
  task_id: string | null
}

export type HubLink = {
  id: string
  title: string
  url: string
  description: string | null
  tags: string[]
  task_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type HubDocument = {
  id: string
  title: string
  file_name: string
  file_type: string
  file_size: number
  file_key: string
  file_url: string
  extracted_text: string | null
  tags: string[]
  task_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * Tipo do fornecedor/colaborador. Por enquanto tudo é "ilustrador" (ver
 * `0020_vendors.sql`); os outros valores existem para diferenciação futura.
 */
export type VendorKind =
  | 'ilustrador'
  | 'fornecedor'
  | 'autor'
  | 'colaborador'
  | 'outro'

export const VENDOR_KINDS: VendorKind[] = [
  'ilustrador',
  'fornecedor',
  'autor',
  'colaborador',
  'outro',
]

export const VENDOR_KIND_LABELS: Record<VendorKind, string> = {
  ilustrador: 'Ilustrador',
  fornecedor: 'Fornecedor',
  autor: 'Autor',
  colaborador: 'Colaborador',
  outro: 'Outro',
}

/** Cor da pill de tipo (15% de opacidade no card, cheia na pill). */
export const VENDOR_KIND_COLORS: Record<VendorKind, string> = {
  ilustrador: '#7B68EE',
  fornecedor: '#3B82F6',
  autor: '#F59E0B',
  colaborador: '#10B981',
  outro: '#6B7280',
}

export type Vendor = {
  id: string
  name: string
  kind: VendorKind
  phone: string | null
  email: string | null
  link1: string | null
  link2: string | null
  link3: string | null
  /** Descrição em Lexical (JSONB), igual `tasks.description`. */
  description: Json | null
  /** Observação curta, texto simples (sem formatação). */
  note: string | null
  pix: string | null
  images: string[]
  image_keys: string[]
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile
        Insert: {
          id: string
          username: string
          full_name?: string | null
          avatar_url?: string | null
          role?: UserRole
          ferias_inicio?: string | null
          ferias_fim?: string | null
          is_active?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          username?: string
          full_name?: string | null
          avatar_url?: string | null
          role?: UserRole
          ferias_inicio?: string | null
          ferias_fim?: string | null
          is_active?: boolean
          created_at?: string
        }
        Relationships: []
      }
      user_preferences: {
        Row: UserPreferences
        Insert: {
          user_id: string
          default_view?: DefaultView
          active_project_id?: string | null
          show_all_tasks?: boolean
          updated_at?: string
        }
        Update: {
          user_id?: string
          default_view?: DefaultView
          active_project_id?: string | null
          show_all_tasks?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      project_folders: {
        Row: ProjectFolder
        Insert: {
          id?: string
          name: string
          color?: string
          kanban_statuses?: KanbanStatusConfig[] | null
          owner_id?: string | null
          order_index?: number
          created_at?: string
        }
        Update: {
          id?: string
          name?: string
          color?: string
          kanban_statuses?: KanbanStatusConfig[] | null
          owner_id?: string | null
          order_index?: number
          created_at?: string
        }
        Relationships: []
      }
      folder_members: {
        Row: FolderMember
        Insert: {
          id?: string
          folder_id: string
          user_id: string
          created_at?: string
        }
        Update: {
          id?: string
          folder_id?: string
          user_id?: string
          created_at?: string
        }
        Relationships: []
      }
      projects: {
        Row: Project
        Insert: {
          id?: string
          name: string
          description?: string | null
          color?: string
          owner_id?: string | null
          folder_id?: string | null
          kanban_statuses?: KanbanStatusConfig[] | null
          archived?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          name?: string
          description?: string | null
          color?: string
          owner_id?: string | null
          folder_id?: string | null
          kanban_statuses?: KanbanStatusConfig[] | null
          archived?: boolean
          created_at?: string
        }
        Relationships: []
      }
      project_members: {
        Row: ProjectMember
        Insert: {
          id?: string
          project_id: string
          user_id: string
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_id?: string
          created_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: Task
        Insert: {
          id?: string
          title: string
          description?: Json | null
          project_id?: string | null
          parent_id?: string | null
          status?: TaskStatus
          priority?: TaskPriority
          start_date?: string | null
          due_date?: string | null
          estimated_hours?: number | null
          actual_hours?: number | null
          order_index?: number
          assigned_to?: string | null
          assignees?: string[] | null
          created_by?: string | null
          tags?: string[] | null
          categories?: string[] | null
          email_remetente?: string | null
          assunto_email?: string | null
          categoria?: PosVendaCategoria | null
          codigo_rastreio?: string | null
          codigo_pedido?: string | null
          nome_cliente?: string | null
          urgencia?: PosVendaUrgencia | null
          precisa_abrir_pi_correios?: boolean
          status_correios?: StatusCorreios | null
          resumo_ia?: string | null
          gmail_thread_id?: string | null
          deleted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          description?: Json | null
          project_id?: string | null
          parent_id?: string | null
          status?: TaskStatus
          priority?: TaskPriority
          start_date?: string | null
          due_date?: string | null
          estimated_hours?: number | null
          actual_hours?: number | null
          order_index?: number
          assigned_to?: string | null
          assignees?: string[] | null
          created_by?: string | null
          tags?: string[] | null
          categories?: string[] | null
          email_remetente?: string | null
          assunto_email?: string | null
          categoria?: PosVendaCategoria | null
          codigo_rastreio?: string | null
          codigo_pedido?: string | null
          nome_cliente?: string | null
          urgencia?: PosVendaUrgencia | null
          precisa_abrir_pi_correios?: boolean
          status_correios?: StatusCorreios | null
          resumo_ia?: string | null
          gmail_thread_id?: string | null
          deleted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      task_comments: {
        Row: TaskComment
        Insert: {
          id?: string
          task_id: string
          author_id: string
          content: string
          created_at?: string
        }
        Update: {
          id?: string
          task_id?: string
          author_id?: string
          content?: string
          created_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: Notification
        Insert: {
          id?: string
          user_id: string
          type: NotificationType
          content: string
          link?: string | null
          read?: boolean
          created_at?: string
          task_id?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          type?: NotificationType
          content?: string
          link?: string | null
          read?: boolean
          created_at?: string
          task_id?: string | null
        }
        Relationships: []
      }
      hub_links: {
        Row: HubLink
        Insert: {
          id?: string
          title: string
          url: string
          description?: string | null
          tags?: string[]
          task_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          url?: string
          description?: string | null
          tags?: string[]
          task_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      hub_documents: {
        Row: HubDocument
        Insert: {
          id?: string
          title: string
          file_name: string
          file_type: string
          file_size?: number
          file_key: string
          file_url: string
          extracted_text?: string | null
          tags?: string[]
          task_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          file_name?: string
          file_type?: string
          file_size?: number
          file_key?: string
          file_url?: string
          extracted_text?: string | null
          tags?: string[]
          task_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      hub_vendors: {
        Row: Vendor
        Insert: {
          id?: string
          name: string
          kind?: VendorKind
          phone?: string | null
          email?: string | null
          link1?: string | null
          link2?: string | null
          link3?: string | null
          description?: Json | null
          note?: string | null
          pix?: string | null
          images?: string[]
          image_keys?: string[]
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          kind?: VendorKind
          phone?: string | null
          email?: string | null
          link1?: string | null
          link2?: string | null
          link3?: string | null
          description?: Json | null
          note?: string | null
          pix?: string | null
          images?: string[]
          image_keys?: string[]
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      resolve_login_email: {
        Args: { p_username: string };
        Returns: string;
      };
      is_project_participant: {
        Args: { p_project_id: string };
        Returns: boolean;
      };
    }
    Enums: Record<string, never>
  }
}