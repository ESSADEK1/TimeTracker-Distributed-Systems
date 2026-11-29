// Options for the PDF report. Kept separate from the generator so jsPDF loads only on export.

export type HeaderStyle = 'gradient' | 'solid' | 'minimal'
export type GroupBy = 'day' | 'project' | 'member'

export interface PdfOptions {
  title: string
  subtitle: string
  notes: string
  colors: [string, string, string]
  headerStyle: HeaderStyle
  font: 'helvetica' | 'times'
  pageSize: 'a4' | 'letter'
  orientation: 'portrait' | 'landscape'
  groupBy: GroupBy
  showAmounts: boolean
  showTags: boolean
  zebra: boolean
  sections: {
    summary: boolean
    chart: boolean
    projects: boolean
    members: boolean
    clients: boolean
    tags: boolean
    entries: boolean
  }
}

export interface PdfContext {
  workspace: string
  plan: string
  preparedBy: string
  filters: string[]
  scope: 'team' | 'self'
}

export const DEFAULT_PDF_OPTIONS: PdfOptions = {
  title: 'Time Report',
  subtitle: '',
  notes: '',
  colors: ['#0A0A0A', '#262626', '#737373'],
  headerStyle: 'gradient',
  font: 'helvetica',
  pageSize: 'a4',
  orientation: 'portrait',
  groupBy: 'day',
  showAmounts: true,
  showTags: true,
  zebra: true,
  sections: { summary: true, chart: true, projects: true, members: true, clients: true, tags: true, entries: true },
}
