export type Folder = { id: string; name: string; color: string }

export type Project = {
  id: string
  name: string
  description: string
  path: string
  folderId: string | null
  tags: string[]
  localUrl: string
  stagingUrl: string
}

export type Store = { version: 1; folders: Folder[]; projects: Project[] }

export type Inspection = {
  exists: boolean
  readme: { file: string; text: string; thin: boolean } | null
  stack: string[]
  tags: string[]
  description: string
  branch: string | null
  remote: string | null
}

export type Api = {
  load(): Promise<Store>
  save(store: Store): Promise<void>
  pickFolder(): Promise<string | null>
  inspect(path: string): Promise<Inspection>
  writeReadme(projectId: string, text: string): Promise<void>
  openFolder(projectId: string): Promise<void>
  openUrl(url: string): Promise<void>
}
