type Shortcut = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey'>

export function workspaceWidthForKey(event: Shortcut, width: number, min: number, max: number) {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  switch (event.key) {
    case 'ArrowLeft':
      return Math.min(max, width + 16)
    case 'ArrowRight':
      return Math.max(min, width - 16)
    case 'Home':
      return min
    case 'End':
      return max
    case 'Enter':
      return 'reset'
  }
}
