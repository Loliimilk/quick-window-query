const itemIcons = {
  notes: <path d="M5 2.5h7l3 3v12H5zM12 2.5v3h3" />,
  folders: <path d="M2.5 5.5h5l1.8 2h8.2v8.5h-15z" />,
  canvases: <><rect x="3" y="3" width="14" height="14" rx="1.5" /><path d="M8 3v14M3 8h5m0 4h9" /></>
}

export default function MaterialIcon({ kind }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true">{itemIcons[kind]}</svg>
}
