import { createContext, useContext, type ComponentProps } from 'react'

export const ButtonSound = createContext<(() => void) | null>(null)

type PixelButtonProps = ComponentProps<'button'> & {
  tone?: 'primary' | 'danger'
}

export function PixelButton({
  tone,
  className = '',
  type = 'button',
  onClick,
  ...props
}: PixelButtonProps) {
  const playSound = useContext(ButtonSound)
  return (
    <button
      type={type}
      className={`pixel-button ${className}`}
      data-tone={tone}
      onClick={(event) => {
        playSound?.()
        onClick?.(event)
      }}
      {...props}
    />
  )
}
