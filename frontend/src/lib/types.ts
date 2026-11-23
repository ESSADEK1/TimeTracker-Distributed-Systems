export type Role = 'owner' | 'admin' | 'member' | 'viewer'
export type PlanId = 'free' | 'pro' | 'business' | 'enterprise'
export type Priority = 'low' | 'medium' | 'high' | 'urgent'

export interface User {
  id: number
  email: string
  name: string
  avatarColor: string
  theme: 'light' | 'dark' | 'system'
  weeklyGoalMinutes: number
  isPlatformAdmin: boolean
  createdAt: string
  avatarUrl: string | null
  preferences: Partial<import("./prefs").Preferences>
}

export interface WorkspaceSummary {
  id: number
  name: string
  role: Role
  ownerId: number
  planId: PlanId
  planName: string
}

export interface Plan {
  id: PlanId
  name: string
  tagline: string
  priceCents: number
  maxMembers: number
  maxProjects: number
  maxClients: number
  maxWorkspaces: number
  historyDays: number
  maxUploadMb: number
  features: string[] | null
  highlights: string[]
  rank: number
}

export interface Usage {
  members: number
  projects: number
  clients: number
  workspaces: number
}

export interface WorkspaceDetail {
  id: number
  name: string
  ownerId: number
  role: Role
  plan: Plan
  planSource: 'free' | 'subscription' | 'admin_grant'
  usage: Usage
}

export interface Client {
  id: number
  name: string
  projects: number
}

export interface Project {
  id: number
  name: string
  color: string
  clientId: number | null
  clientName: string | null
  billable: boolean
  hourlyRateCents: number | null
  estimateMinutes: number | null
  archived: boolean
  createdAt: string
  trackedSeconds: number
  openTasks: number
  doneTasks: number
  firstBoardId: number | null
}

export interface Board {
  id: number
  projectId: number
  name: string
  taskCount: number
}

export interface Column {
  id: number
  name: string
  position: number
  isDone: boolean
}

export interface Task {
  id: number
  projectId: number
  projectName: string
  projectColor: string
  boardId: number
  columnId: number
  title: string
  description: string
  assigneeId: number | null
  assigneeName: string | null
  assigneeColor: string | null
  dueDate: string | null
  priority: Priority
  labels: string[]
  estimateMinutes: number | null
  position: number
  completedAt: string | null
  createdAt: string
  trackedSeconds: number
  checklistTotal: number
  checklistDone: number
  commentCount: number
  startDate: string | null
  coverUrl: string | null
  coverColor: string | null
  coverAttachmentId: number | null
  attachmentCount: number
  assigneeAvatar: string | null
}

export interface Comment {
  id: number
  body: string
  userId: number
  userName: string
  avatarColor: string
  avatarUrl: string | null
  createdAt: string
}

export interface ChecklistItem {
  id: number
  text: string
  done: boolean
  position: number
}

export interface Entry {
  id: number
  workspaceId: number
  userId: number
  userName: string
  userColor: string
  projectId: number | null
  projectName: string | null
  projectColor: string | null
  clientName: string | null
  taskId: number | null
  taskTitle: string | null
  description: string
  startAt: string
  endAt: string | null
  durationSeconds: number
  billable: boolean
  tags: string[]
  hourlyRateCents: number | null
  userAvatar: string | null
}

export interface Member {
  userId: number
  name: string
  email: string
  avatarColor: string
  role: Role
  joinedAt: string
  weekSeconds: number
  avatarUrl: string | null
}

export interface Attachment {
  id: number
  filename: string
  mime: string
  size: number
  isImage: boolean
  url: string
  userId: number
  userName: string
  createdAt: string
}

export interface Activity {
  id: number
  kind: string
  detail: string
  userName: string | null
  createdAt: string
}

export interface Bucket {
  key: string
  id?: number
  label: string
  color?: string
  seconds: number
  billableSeconds: number
  amountCents: number
}

export interface ReportSummary {
  from: string
  to: string
  historyLimited: boolean
  historyDays: number
  totalSeconds: number
  billableSeconds: number
  amountCents: number
  entryCount: number
  byProject: Bucket[]
  byUser: Bucket[]
  byClient: Bucket[]
  byTag: Bucket[]
  byDay: { date: string; seconds: number }[]
  entries: Entry[]
}

export interface Dashboard {
  todaySeconds: number
  weekSeconds: number
  weeklyGoalMinutes: number
  weekAmountCents: number
  week: { date: string; seconds: number }[]
  todayEntries: Entry[]
  weekEntries: Entry[]
  focus: Task[]
  stats: {
    myOpenTasks: number
    overdue: number
    completedThisWeek: number
    activeProjects: number
    teamSecondsWeek: number
  }
  projects: Project[]
  tracking: Entry[]
}
