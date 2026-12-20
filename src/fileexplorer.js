import React, { useEffect, useMemo, useState } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { FileTree, SidebarPanel } from './components'

// Keep pending reads across expansion changes. Refresh and workspace changes
// start a new cache so late results from an old directory cannot replace it.
function Directory({ folder, refresh, onRetry, ...props }) {
  const [expanded, setExpanded] = useState(new Set())
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const cache = useMemo(() => new Map(), [folder, refresh])

  useEffect(() => {
    let active = true
    async function read(path) {
      if (!cache.has(path)) cache.set(path, window.api.readDirectory(path))
      const result = await cache.get(path)
      if (!result.success) throw Error(result.error)
      return Promise.all(result.files.map(async file => {
        const item = { ...file, id: file.path }
        if (file.type === 'folder' && expanded.has(file.path)) {
          try {
            item.children = await read(file.path)
          } catch (reason) {
            // A single inaccessible folder must not hide its siblings.
            if (active) setError(file.name + ' — ' + reason.message)
          }
        }
        return item
      }))
    }
    setLoading(true)
    setError('')
    read(folder).then(files => { if (active) setItems(files) })
      .catch(reason => {
        if (active) {
          setItems([])
          setError(reason.message)
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [folder, expanded, cache])

  return <>
    {error && <div className="mdn-tree__message" role="alert">
      {error} <button className="mdn-button" onClick={onRetry}>Try again</button>
    </div>}
    <FileTree items={items} loading={loading} expandedIds={expanded}
      onExpandedChange={setExpanded} emptyState={!error && <div className="mdn-tree__message">No notes</div>}
      {...props} />
  </>
}

export function FileExplorer({ onFileClick, activePath, dirty, refresh = 0 }) {
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [manual, setManual] = useState(0)
  const reload = () => setManual(n => n + 1)
  const chooseFolder = async () => {
    try {
      const path = await window.api.workspace(true)
      if (path) {
        setError('')
        setFolder(path)
        reload()
      }
    } catch (reason) { setError(reason.message) }
  }

  useEffect(() => {
    let active = true
    window.api.workspace(false).then(path => {
      if (active) setFolder(previous => previous || path)
    }).catch(reason => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [])

  return (
    <SidebarPanel title={folder.split(/[\\/]/).filter(Boolean).pop() || 'Explorer'} actions={[
      { id: 'open', label: 'Open Folder', icon: FolderOpen, onClick: chooseFolder },
      { id: 'refresh', label: 'Refresh', icon: RefreshCw, onClick: reload }
    ]}>
      {error && <div role="alert">{error}</div>}
      {folder && <Directory key={folder} folder={folder} refresh={refresh + manual}
        activeId={activePath} dirtyIds={dirty && activePath ? [activePath] : []}
        onRetry={reload} onOpen={item => onFileClick(item.path)} />}
    </SidebarPanel>
  )
}
