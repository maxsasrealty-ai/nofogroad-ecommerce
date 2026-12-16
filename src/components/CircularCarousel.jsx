import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './CircularCarousel.css'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const wrap = degrees => ((((degrees + 180) % 360) + 360) % 360) - 180

const CircularCarousel = ({
  items = [],
  preset = 'cylinder',
  intro = 'rise',
  cardWidth = 220,
  aspectRatio = 1,
  gap = 25,
  autoplay = 'drift',
  speed = 14,
  interval = 3,
  direction = 'left',
  draggable = true,
  snap = true,
  pauseOnHover = true,
  focusOnClick = true,
  depthFade = 0.55,
  fadeColor = '#000000',
  cornerRadius = 12,
  captions = false,
  onChange,
  onItemClick,
  className = '',
  style
}) => {
  const list = items.length ? items : Array.from({ length: 10 }, (_, index) => ({
    src: `${import.meta.env.BASE_URL}images/img_scroll/${index + 1}.jpg`,
    alt: `NoFogRoad riding gear photo ${index + 1}`,
    title: `Riding gear ${String(index + 1).padStart(2, '0')}`
  }))
  const count = list.length
  const step = 360 / count
  const cardHeight = cardWidth / clamp(aspectRatio, 0.2, 5)
  const radius = useMemo(() => {
    const pitch = cardWidth + gap
    return Math.max(pitch / (2 * Math.sin(Math.PI / Math.max(count, 3))), cardWidth * 0.6)
  }, [cardWidth, count, gap])
  const rootRef = useRef(null)
  const ringRef = useRef(null)
  const cardRefs = useRef([])
  const angleRef = useRef(0)
  const targetRef = useRef(null)
  const pressRef = useRef(null)
  const hoverRef = useRef(false)
  const suppressClickRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const onItemClickRef = useRef(onItemClick)
  const [active, setActive] = useState(0)
  const [fit, setFit] = useState(1)
  const [ready, setReady] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)

  onChangeRef.current = onChange
  onItemClickRef.current = onItemClick

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(query.matches)
    update()
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all(list.map(item => new Promise(resolve => {
      const image = new Image()
      image.onload = () => image.decode ? image.decode().then(resolve, resolve) : resolve()
      image.onerror = resolve
      image.src = item.src
    }))).then(() => {
      if (!cancelled) setReady(true)
    })
    return () => { cancelled = true }
  }, [list])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    const measure = () => {
      const bounds = root.getBoundingClientRect()
      const ringWidth = (radius + cardWidth / 2) * 2
      const availableHeight = bounds.height - (captions ? 88 : 20)
      const widthFit = bounds.width < 600
        ? bounds.width * 0.82 / (cardWidth * 1.7)
        : bounds.width * 0.94 / ringWidth
      setFit(Math.min(1, widthFit, availableHeight * 0.9 / cardHeight))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    measure()
    return () => observer.disconnect()
  }, [captions, cardHeight, cardWidth, radius])

  useEffect(() => {
    let frame = 0
    let previous = 0
    let nextStep = 0
    let currentActive = -1
    const directionSign = direction === 'right' ? 1 : -1
    const animate = now => {
      frame = requestAnimationFrame(animate)
      const elapsed = previous ? Math.min((now - previous) / 1000, 0.05) : 0
      previous = now
      const isPaused = (pauseOnHover && hoverRef.current) || dragging

      if (targetRef.current !== null) {
        const remaining = targetRef.current - angleRef.current
        angleRef.current += remaining * (1 - Math.exp(-elapsed * 10))
        if (Math.abs(remaining) < 0.08) {
          angleRef.current = targetRef.current
          targetRef.current = null
        }
      } else if (autoplay === 'drift' && !isPaused && !reducedMotion) {
        angleRef.current += speed * directionSign * elapsed
      } else if (autoplay === 'step' && !isPaused && !reducedMotion) {
        if (!nextStep) nextStep = now + interval * 1000
        if (now >= nextStep) {
          targetRef.current = angleRef.current - step * directionSign
          nextStep = now + interval * 1000
        }
      } else {
        nextStep = 0
      }

      if (ringRef.current) ringRef.current.style.transform = `rotateY(${angleRef.current}deg)`
      cardRefs.current.forEach((card, index) => {
        if (!card) return
        const facing = Math.cos(wrap(index * step + angleRef.current) * Math.PI / 180)
        const fade = clamp(depthFade, 0, 1) * Math.pow((1 - facing) / 2, 1.25)
        card.style.setProperty('--cc-depth', fade.toFixed(3))
        card.style.zIndex = String(Math.round((facing + 1) * 100))
      })
      const nextActive = ((Math.round(-angleRef.current / step) % count) + count) % count
      if (nextActive !== currentActive) {
        currentActive = nextActive
        setActive(nextActive)
        onChangeRef.current?.(nextActive)
      }
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [autoplay, count, depthFade, direction, dragging, interval, pauseOnHover, reducedMotion, speed, step])

  const focusIndex = useCallback(index => {
    let target = -index * step
    target += 360 * Math.round((angleRef.current - target) / 360)
    targetRef.current = target
  }, [step])

  const handlePointerDown = event => {
    if (!draggable || event.button !== 0) return
    hoverRef.current = true
    pressRef.current = { id: event.pointerId, x: event.clientX, angle: angleRef.current, moved: false }
  }

  const handlePointerMove = event => {
    const press = pressRef.current
    if (!press || press.id !== event.pointerId) return
    const distance = event.clientX - press.x
    if (!press.moved && Math.abs(distance) < 5) return
    if (!press.moved) {
      press.moved = true
      setDragging(true)
      rootRef.current?.setPointerCapture(event.pointerId)
    }
    angleRef.current = press.angle + distance * 0.42
    targetRef.current = null
  }

  const releasePointer = event => {
    const press = pressRef.current
    if (!press || press.id !== event.pointerId) return
    pressRef.current = null
    hoverRef.current = false
    if (!press.moved) return
    suppressClickRef.current = true
    setDragging(false)
    if (snap) focusIndex(((Math.round(-angleRef.current / step) % count) + count) % count)
  }

  const handleKeyDown = event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') focusIndex((active + 1) % count)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') focusIndex((active - 1 + count) % count)
    else if (event.key === 'Home') focusIndex(0)
    else if (event.key === 'End') focusIndex(count - 1)
    else if (event.key === 'Enter' || event.key === ' ') onItemClickRef.current?.(list[active], active)
    else return
    event.preventDefault()
  }

  const current = list[active] || list[0]
  return <div
    ref={rootRef}
    className={`circular-carousel ${className}`.trim()}
    style={{ ...style, '--cc-fade': fadeColor, '--cc-radius': `${Math.max(0, cornerRadius)}px`, '--cc-card-width': `${cardWidth}px`, '--cc-card-height': `${cardHeight}px`, '--cc-fit': fit }}
    role="region"
    aria-roledescription="carousel"
    aria-label="Rider photos"
    tabIndex={0}
    data-preset={preset}
    data-intro={reducedMotion ? 'none' : intro}
    data-ready={ready ? '' : undefined}
    data-dragging={dragging ? '' : undefined}
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={releasePointer}
    onPointerCancel={releasePointer}
    onPointerEnter={event => { if (event.pointerType === 'mouse') hoverRef.current = true }}
    onPointerLeave={event => { if (event.pointerType === 'mouse' && !pressRef.current) hoverRef.current = false }}
    onKeyDown={handleKeyDown}
  >
    <div className="circular-carousel__view">
      <div className="circular-carousel__stage" style={{ transform: `scale(${fit})` }}>
        <div ref={ringRef} className="circular-carousel__ring">
          {list.map((item, index) => <button
            key={`${item.src}-${index}`}
            ref={element => { cardRefs.current[index] = element }}
            type="button"
            className="circular-carousel__card"
            style={{ transform: `rotateY(${index * step}deg) translateZ(${radius}px)`, animationDelay: `${Math.abs(wrap(index * step)) * 2}ms` }}
            aria-label={`${item.title || item.alt || `Image ${index + 1}`}, ${index + 1} of ${count}`}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false
                return
              }
              if (focusOnClick) focusIndex(index)
              onItemClickRef.current?.(item, index)
            }}
          >
            <span className="circular-carousel__frame">
              <img src={item.src} alt={item.alt || ''} draggable="false" decoding="async"/>
              <span className="circular-carousel__shade"/>
            </span>
          </button>)}
        </div>
      </div>
    </div>
    {captions && current && <div className="circular-carousel__caption" aria-hidden="true">
      <span className="circular-carousel__title" key={active}>{current.title || current.alt}
        {current.subtitle && <span className="circular-carousel__subtitle">{current.subtitle}</span>}
      </span>
      <span className="circular-carousel__count">{String(active + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</span>
    </div>}
    <span className="circular-carousel__live" aria-live="polite" aria-atomic="true">{`${current?.title || current?.alt}, ${active + 1} of ${count}`}</span>
  </div>
}

export default CircularCarousel