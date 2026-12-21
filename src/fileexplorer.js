import React, { useCallback, useEffect, useState } from 'react'
import { ChevronsDownUp, FolderOpen, RefreshCw } from 'lucide-react'
import { EmptyState, FileTree, SidebarPanel } from './components'

async function load(path, expanded) {
  const result = await window.api.readDirectory(path)
  if (!result.success) throw Error(result.error)
  return Promise.all(result.files.map(async item => ({
    ...item, id: item.path,
    children: item.type === 'folder' && expanded.has(item.path) ? await load(item.path, expanded) : undefined
  })))
}

export function FileExplorer({ activePath, dirtyPaths, refresh, onFileClick }) {
  const [folder, setFolder] = useState('')
  const [expanded, setExpanded] = useState(new Set())
  const [tree, setTree] = useState({ loading: true })
  const [manual, setManual] = useState(0)
  const workspace = useCallback(async choose => {
    try {
      const root = await window.api.workspace(choose)
      if (root) {
        setExpanded(new Set())
        setFolder(root)
      }
    } catch (error) { setTree({ error: error.message }) }
  }, [])
  const retry = () => folder ? setManual(n => n + 1) : workspace(false)
  useEffect(() => { workspace(false) }, [workspace])
  useEffect(() => {
    if (!folder) return
    let active = true
    setTree(previous => ({ items: previous.items, loading: true }))
    load(folder, expanded).then(items => {
      if (active) setTree({ items })
    }).catch(error => { if (active) setTree({ error: error.message }) })
    return () => { active = false }
  }, [folder, refresh, manual, expanded])

  return (
    <SidebarPanel title={folder.split(/[\\/]/).pop() || 'Explorer'} actions={[
      { id: 'folder', label: 'Open Folder', icon: FolderOpen, onClick: () => workspace(true) },
      { id: 'refresh', label: 'Refresh', icon: RefreshCw, onClick: retry },
      { id: 'collapse', label: 'Collapse all folders', icon: ChevronsDownUp, onClick: () => setExpanded(new Set()) }
    ]}>
      <FileTree {...tree} activeId={activePath} dirtyIds={dirtyPaths} expandedIds={expanded}
        onExpandedChange={setExpanded} onOpen={item => onFileClick(item.path)} onRetry={retry}
        emptyState={<EmptyState compact title="No notes" description="Open a folder or create a new note." />} />
    </SidebarPanel>
  )
}
