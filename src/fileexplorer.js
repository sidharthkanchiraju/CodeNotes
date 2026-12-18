import React, { useCallback, useEffect, useState } from 'react'
import { ChevronRight, ChevronDown, File, Folder } from 'lucide-react'

function Directory({ path, level = 0, refresh, ...props }) {
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    setError('')
    window.api.readDirectory(path).then(result => {
      if (!active) return
      if (result.success) setFiles(result.files)
      else setError(result.error)
    }).catch(reason => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [path, refresh, retry])

  if (error) return <div role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>Retry</button></div>
  if (!files) return <div role="status">Loading…</div>
  if (!files.length) return <div style={{ paddingLeft: level * 20 + 10 }}>No notes</div>
  return files.map(item => (
    <FileTreeItem key={item.path} item={item} level={level} refresh={refresh} {...props} />
  ))
}

function FileTreeItem({ item, level = 0, onFileClick, activePath, refresh }) {
  const [expanded, setExpanded] = useState(false)
  const folder = item.type === 'folder'
  return (
    <div>
      <button
        type="button"
        aria-expanded={folder ? expanded : undefined}
        aria-current={activePath === item.path ? 'page' : undefined}
        onClick={() => folder ? setExpanded(value => !value) : onFileClick(item.path)}
        style={{
          padding: '5px 10px', paddingLeft: level * 20 + 10,
          cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px',
          border: 0, width: '100%', textAlign: 'left', font: 'inherit',
          overflowWrap: 'anywhere', backgroundColor: activePath === item.path ? '#eee' : 'transparent'
        }}
      >
        {folder && (expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />)}
        {folder ? <Folder size={16} /> : <File size={16} />}
        <span>{item.name}</span>
      </button>
      {folder && expanded && (
        <Directory path={item.path} level={level + 1} onFileClick={onFileClick}
          activePath={activePath} refresh={refresh} />
      )}
    </div>
  )
}

function FileExplorer({ onFileClick, activePath, refresh = 0 }) {
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [manual, setManual] = useState(0)
  const workspace = useCallback(async choose => {
    try {
      const path = await window.api.workspace(choose)
      if (path) {
        setError('')
        setFolder(path)
        setManual(n => n + 1)
      }
    } catch (reason) { setError(reason.message) }
  }, [])

  useEffect(() => { workspace(false) }, [workspace])

  return (
    <div style={{
      width: '250px', height: '100vh', borderRight: '1px solid #ccc',
      overflowY: 'auto', backgroundColor: '#fafafa', overflowWrap: 'anywhere'
    }}>
      <div style={{ padding: '10px', fontWeight: 'bold', borderBottom: '1px solid #ccc' }}>
        Explorer{' '}
        <button onClick={() => workspace(true)} title={folder}>Open Folder</button>{' '}
        <button onClick={() => setManual(n => n + 1)}>Refresh</button>
      </div>
      {error && <div role="alert">{error}</div>}
      {folder && <Directory key={folder} path={folder} onFileClick={onFileClick}
        activePath={activePath} refresh={refresh + manual} />}
    </div>
  )
}

export { FileExplorer, FileTreeItem }
