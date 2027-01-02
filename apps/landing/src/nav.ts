const menu = document.querySelector<HTMLButtonElement>('.toggle')!
const navLinks = document.querySelector<HTMLElement>('#navigation')!

function setMenu(open: boolean) {
  menu.setAttribute('aria-expanded', String(open))
  navLinks.classList.toggle('open', open)
  if (open) navLinks.querySelector('a')?.focus()
}

menu.addEventListener('click', () => setMenu(!navLinks.classList.contains('open')))
document.addEventListener('click', (event) => {
  if (navLinks.classList.contains('open') && !menu.contains(event.target as Node)) setMenu(false)
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navLinks.classList.contains('open')) {
    setMenu(false)
    menu.focus()
  }
})
