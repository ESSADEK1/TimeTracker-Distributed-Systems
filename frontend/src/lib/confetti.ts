/** A tiny dependency-free confetti burst from a screen point. Skipped under reduced motion. */
export function confetti(x = window.innerWidth / 2, y = window.innerHeight / 3, count = 70) {
  if (document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const styles = getComputedStyle(document.documentElement)
  const colors = [styles.getPropertyValue('--brand'), styles.getPropertyValue('--brand-deep'), styles.getPropertyValue('--brand-soft'), '#0A0A0A', '#737373', '#D4D4D4'].map((c) => c.trim())
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span')
    el.className = 'confetti-piece'
    el.style.background = colors[i % colors.length]
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    document.body.appendChild(el)
    const angle = Math.random() * Math.PI * 2
    const velocity = 140 + Math.random() * 260
    const dx = Math.cos(angle) * velocity
    const dy = Math.sin(angle) * velocity - 180
    const rot = Math.random() * 720 - 360
    el.animate(
      [
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy + 420}px) rotate(${rot}deg)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 700, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' },
    ).onfinish = () => el.remove()
  }
}
