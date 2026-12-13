import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { ArrowLeft, ArrowUp, BookOpen, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NAV } from '@/routes'
import { useWorkspace } from '@/workspace'
import { MAX_TABS, storageKey } from '@/workspace-model'
import { useNavPermissions } from './permissions'
import { languages, actions, lessons, type Language } from './guide-copy'

export const guideKey = (user: string, server: string) => 'guide.' + storageKey(user, server)

function preference(key: string): Language | null {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'hi' || saved === 'pa' || saved === 'en') return saved
  } catch { /* The tour remains available without storage. */ }
  return null
}

const destinations = NAV.flatMap(section => section.items)

/** Point to real controls, including links below the visible part of the sidebar. */
function useSpotlight(selector: string | undefined) {
  const [box, setBox] = useState<DOMRect>()
  useLayoutEffect(() => {
    const target = selector && document.querySelector(selector)
    if (!target) { setBox(undefined); return }
    const measure = () => {
      target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      const rect = target.getBoundingClientRect()
      setBox(rect.width && rect.height ? rect : undefined)
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined
    observer?.observe(target)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [selector])
  return box
}

export function Guide({ accountKey }: { accountKey: string }) {
  const [saved] = useState(() => preference(accountKey))
  const [paused, setPaused] = useState<number | null>(null)
  const [lang, setLang] = useState<Language>(saved ?? 'en')
  const [step, setStep] = useState<number | null>(() => saved ? null : -1)
  const [course, setCourse] = useState(lessons)
  const allowed = useNavPermissions(true)
  const ws = useWorkspace()
  const trigger = useRef<HTMLButtonElement>(null)
  const [choose, start, later, back, next, finish, open, progress, close] = actions[lang]
  const lesson = step !== null && step >= 0 ? course[step] : undefined
  const destination = destinations.find(i => i.path === lesson?.path)
  const target = lesson?.target && document.querySelector(lesson.target) ? lesson.target : undefined
  const box = useSpotlight(!lesson ? undefined : target ?? (destination ? `[data-guide-nav="${destination.path}"]` :
    step === 0 ? '[data-guide-search]' : '[data-guide-trigger]'))
  const Pointer = destination ? ArrowLeft : ArrowUp
  const canVisit = !target && destination && (!destination.doctype || allowed(destination.doctype))
    && !ws.active.dirty && ws.state.tabs.length < MAX_TABS
  const end = () => {
    try { localStorage.setItem(accountKey, lang) } catch { /* device storage disabled */ }
    setStep(null)
  }
  function begin() {
    setCourse(lessons.filter(l => {
      if (!l.path) return true
      const item = destinations.find(i => i.path === l.path)
      return item && (!item.doctype || allowed(item.doctype))
    }))
    setStep(0)
  }

  return <Dialog.Root open={step !== null} onOpenChange={yes => {
    if (!yes) return end()
    setStep(paused ?? -1)
    setPaused(null)
  }}>
    <Dialog.Trigger asChild>
      <Button data-guide-trigger="" ref={trigger} variant="outline" title="Guide · हिन्दी · ਪੰਜਾਬੀ"><BookOpen /> Guide{paused !== null && ' · ' + (paused + 1) + '/' + course.length}</Button>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className={box ? 'fixed inset-0 z-[80] overflow-clip' : 'fixed inset-0 z-[80] bg-black/50'}>
        {box && <>
          <div aria-hidden className="absolute rounded-lg ring-2 ring-white" style={{
            left: box.left - 2, top: box.top - 2, width: box.width + 4, height: box.height + 4,
            boxShadow: '0 0 0 2px white, 0 0 0 6px #2563eb, 0 0 0 200vmax rgb(0 0 0 / 55%)',
          }} />
          <Pointer aria-hidden size={32} strokeWidth={3} className="absolute text-white" style={{
            left: destination ? box.right + 10 : box.left + box.width / 2 - 16,
            top: destination ? box.top + box.height / 2 - 16 : box.bottom + 10,
          }} />
        </>}
      </Dialog.Overlay>

      <Dialog.Content lang={lang} data-guide="" className="fixed left-1/2 top-1/2 z-[81] max-h-[90vh] w-[min(34rem,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-background p-5 text-base text-foreground shadow-xl sm:p-7"
        style={box ? destination ? { left: Math.min(innerWidth - 280, Math.max(innerWidth / 2, box.right + 48 + 272)) } : { top: '56%', maxHeight: '72vh' } : undefined}
        onInteractOutside={e => e.preventDefault()} onCloseAutoFocus={e => { e.preventDefault(); trigger.current?.focus() }}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold text-primary"><BookOpen size={20} /> Monika Engineers</span>
          <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label={close}><X /></Button></Dialog.Close>
        </div>
        <div className="my-4 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="group" aria-label={choose}>
          {(Object.keys(languages) as Language[]).map(code =>
            <Button className="h-11 px-1 text-base" key={code} lang={code} aria-pressed={lang === code}
              onClick={() => setLang(code)} variant={lang === code ? 'default' : 'ghost'}>{languages[code]}</Button>)}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {lesson && step !== null && <>
            <div className="flex gap-1" aria-hidden>{course.map((_, i) => <span key={i} className={i <= step ? 'h-1 flex-1 rounded bg-primary' : 'h-1 flex-1 rounded bg-muted'} />)}</div>
            <p className="mb-2 mt-5 text-sm font-semibold text-muted-foreground">{progress} {step + 1} / {course.length} {destination && ' · ' + destination.label}</p>
          </>}
          <Dialog.Title className="m-0 text-xl font-semibold">{lesson ? lesson[lang][0] : choose}</Dialog.Title>
          <Dialog.Description className="mt-3 mb-6 text-base leading-relaxed text-muted-foreground">
            {lesson ? lesson[lang][1] : <>
              <span className="block" lang="en">Learn how to use the app. Replay anytime from Guide.</span>
              <span className="block" lang="hi">ऐप चलाना सीखें। जब चाहें Guide से दोबारा देखें।</span>
              <span className="block" lang="pa">ਐਪ ਚਲਾਉਣਾ ਸਿੱਖੋ। ਜਦੋਂ ਚਾਹੋ Guide ਤੋਂ ਦੁਬਾਰਾ ਦੇਖੋ।</span>
            </>}
          </Dialog.Description>
        </div>
        <div className="flex items-center justify-between gap-2">
          {lesson && step !== null ? <>
            <Button variant="outline" className="h-11" onClick={() => setStep(step - 1)}>{back}</Button>
            {canVisit && <Button className="h-11" variant="secondary" onClick={() => {
              ws.openTab(destination.path)
              setPaused(step)
              end()
            }}>{open}</Button>}
            <Button className="h-11" onClick={() => step + 1 === course.length ? end() : setStep(step + 1)}>{step + 1 === course.length ? finish : next}</Button>
          </> : <>
            <Button className="h-11" variant="ghost" onClick={end}>{later}</Button>
            <Button className="h-11" onClick={begin} disabled={!allowed.ready}>{allowed.ready ? start : '…'}</Button>
          </>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
