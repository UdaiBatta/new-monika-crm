import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NAV } from '@/routes'
import { useWorkspace } from '@/workspace'
import { MAX_TABS, storageKey } from '@/workspace-model'
import { useNavPermissions } from './permissions'
import { languages, actions, lessons, moreLessons, holdTip, visit, unavailable, blocked, type Language } from './guide-copy'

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
  const [found, setFound] = useState(false)
  const [box, setBox] = useState<DOMRect>()
  useLayoutEffect(() => {
    if (!selector) { setBox(undefined); return }
    let target: Element | null = null
    function measure() {
      const rect = target?.getBoundingClientRect()
      setBox(rect?.width && rect.height ? rect : undefined)
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined
    const locate = () => {
      const el = document.querySelector(selector)
      if (el === target && el) return
      observer?.disconnect()
      target = el
      setFound(!!target)
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      if (target) observer?.observe(target)
      measure()
    }
    locate()
    const changes = new MutationObserver(locate)
    changes.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true })
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      changes.disconnect()
      observer?.disconnect()
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [selector])
  return { box, found }
}

export function Guide({ accountKey }: { accountKey: string }) {
  const [saved] = useState(() => preference(accountKey))
  const [detail, setDetail] = useState(-1)
  const [lang, setLang] = useState<Language>(saved ?? 'en')
  const [step, setStep] = useState<number | null>(() => saved ? null : -1)
  const [topic, setTopic] = useState('')
  const [course, setCourse] = useState(lessons)
  const allowed = useNavPermissions(true)
  const ws = useWorkspace()
  const trigger = useRef<HTMLButtonElement>(null)
  const [choose, start, later, back, next, finish, open, progress, close] = actions[lang]
  const lesson = step !== null && step >= 0 ? course[step] : undefined
  const destination = destinations.find(i => i.path === lesson?.path)
  const tip = lesson?.tips[destination ? detail : 0]
  const selector = tip?.selector ?? (destination && `[data-guide-nav="${destination.path}"]`)
  const { box, found } = useSpotlight(selector)
  const sidebar = !!destination && !tip
  const below = !box || box.bottom < innerHeight / 2
  const Pointer = sidebar ? ArrowLeft : below ? ArrowUp : ArrowDown
  const route = sidebar ? destination.path : tip?.route
  const canVisit = route && destination && (!destination.doctype || allowed(destination.doctype))
    && !ws.active.dirty && (ws.state.tabs.length < MAX_TABS || ws.state.tabs.some(t => t.path === route))
  function enter() {
    if (!canVisit || !route || !found) return
    ws.openTab(route)
    setDetail(detail + 1)
  }
  function forward() {
    if (step === null) return
    if (step + 1 === course.length) return end()
    if (destination && detail >= 0 && !route && detail + 1 < lesson!.tips.length) {
      setDetail(detail + 1)
    } else {
      setDetail(-1)
      setStep(step + 1)
    }
  }
  function previous() {
    if (step === null) return
    if (detail >= 0) {
      if (lesson?.tips[detail - 1]?.route) ws.openTab(lesson.path)
      setDetail(detail - 1)
    } else setStep(step - 1)
  }
  const end = () => {
    try { localStorage.setItem(accountKey, lang) } catch { /* device storage disabled */ }
    setStep(null)
  }
  function begin() {
    if (topic === 'hold') {
      setCourse([{ path: '', title: { en: 'On hold', hi: 'रुका हुआ काम', pa: 'ਰੁਕਿਆ ਕੰਮ' }, tips: [holdTip] }, lessons[lessons.length - 1]!])
      setStep(0)
      return
    }
    const selected = topic && [...lessons, ...moreLessons].find(l => l.path === topic)
    setCourse(selected ? [selected, lessons[lessons.length - 1]!] : lessons.filter(l => {
      if (!l.path) return true
      const item = destinations.find(i => i.path === l.path)
      return item && (!item.doctype || allowed(item.doctype))
    }))
    setStep(0)
  }

  return <Dialog.Root open={step !== null} onOpenChange={yes => {
    if (!yes) return end()
    setTopic('')
    setStep(-1)
    setDetail(-1)
  }}>
    <Dialog.Trigger asChild>
      <Button data-guide-trigger="" ref={trigger} variant="outline" title="Guide · हिन्दी · ਪੰਜਾਬੀ"><BookOpen /> Guide</Button>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className={box ? 'fixed inset-0 z-[80] overflow-clip' : 'fixed inset-0 z-[80] bg-black/50'}>
        {box && <>
          <div aria-hidden data-guide-highlight={selector} onClick={canVisit ? enter : undefined} className={canVisit ? "absolute cursor-pointer rounded-lg" : "absolute rounded-lg"} style={{
            left: box.left - 2, top: box.top - 2, width: box.width + 4, height: box.height + 4,
            boxShadow: '0 0 0 2px white, 0 0 0 6px #2563eb, 0 0 0 200vmax rgb(0 0 0 / 55%)',
          }} />
          <Pointer aria-hidden size={32} strokeWidth={3} className="absolute text-white" style={{
            left: sidebar ? box.right + 10 : box.left + box.width / 2 - 16,
            top: sidebar ? box.top + box.height / 2 - 16 : below ? box.bottom + 9 : box.top - 41,
          }} />
        </>}
      </Dialog.Overlay>

      <Dialog.Content lang={lang} data-guide="" className="fixed left-1/2 top-1/2 z-[81] max-h-[90vh] w-[min(34rem,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-background p-5 text-base text-foreground shadow-xl sm:p-7"
        style={box ? sidebar ? { left: Math.max(innerWidth / 2, box.right + 48 + 272) } :
          { top: below ? box.bottom + 45 : 'auto', bottom: below ? 'auto' : innerHeight - box.top + 45,
            translate: '-50% 0', maxHeight: (below ? innerHeight - box.bottom : box.top) - 55 } : undefined}
        onInteractOutside={e => e.preventDefault()} onCloseAutoFocus={e => { e.preventDefault(); trigger.current?.focus() }}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold text-primary"><BookOpen size={20} /> Monika Engineers</span>
          <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label={close}><X /></Button></Dialog.Close>
        </div>
        <div className="my-3 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="group" aria-label={choose}>
          {(Object.keys(languages) as Language[]).map(code =>
            <Button className="h-11 px-1 text-base" key={code} lang={code} aria-pressed={lang === code}
              onClick={() => setLang(code)} variant={lang === code ? 'default' : 'ghost'}>{languages[code]}</Button>)}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {lesson && step !== null && <>
            <div className="flex gap-1" aria-hidden>{course.map((_, i) => <span key={i} className={i <= step ? 'h-1 flex-1 rounded bg-primary' : 'h-1 flex-1 rounded bg-muted'} />)}</div>
            <p className="mb-2 mt-5 text-sm font-semibold text-muted-foreground">{progress} {step + 1} / {course.length} {destination && ' · ' + destination.label}{destination && tip && ` · ${detail + 1}/${lesson.tips.length}`}</p>
          </>}
          <Dialog.Title className="m-0 text-xl font-semibold">{lesson ? lesson.title[lang] : choose}</Dialog.Title>
          <Dialog.Description className="mt-3 mb-6 text-base leading-relaxed text-muted-foreground">
            {lesson ? !found ? unavailable[lang] : route && !canVisit ? blocked[lang] : tip?.text[lang] ?? visit[lang] : <>
              <span className="block" lang="en">Learn how to use the app. Replay anytime from Guide.</span>
              <span className="block" lang="hi">ऐप चलाना सीखें। जब चाहें Guide से दोबारा देखें।</span>
              <span className="block" lang="pa">ਐਪ ਚਲਾਉਣਾ ਸਿੱਖੋ। ਜਦੋਂ ਚਾਹੋ Guide ਤੋਂ ਦੁਬਾਰਾ ਦੇਖੋ।</span>
            </>}
          </Dialog.Description>
        </div>
        {!lesson && <select className="mb-4 w-full rounded-md border border-border bg-background p-2 text-base focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={{ en: 'Guide topic', hi: 'विषय', pa: 'ਵਿਸ਼ਾ' }[lang]} value={topic} onChange={e => setTopic(e.target.value)}>
          <option value="">{{ en: 'Quick tour', hi: 'मुख्य जानकारी', pa: 'ਮੁੱਖ ਜਾਣਕਾਰੀ' }[lang]}</option>
          {document.querySelector(holdTip.selector) && <option value="hold">On hold</option>}
          {NAV.map(section => <optgroup key={section.label} label={section.label}>
            {section.items.filter(i => !i.doctype || allowed(i.doctype)).map(i => <option key={i.path} value={i.path}>{i.label}</option>)}
          </optgroup>)}
        </select>}
        <div className="flex items-center justify-between gap-2">
          {lesson && step !== null ? <>
            <Button variant="outline" className="h-11" onClick={previous}>{back}</Button>
            {canVisit && found && <Button className="h-11" onClick={enter}>{open}</Button>}
            <Button className="h-11" variant={canVisit ? "outline" : "default"} onClick={forward}>{step + 1 === course.length ? finish : next}</Button>
          </> : <>
            <Button className="h-11" variant="ghost" onClick={end}>{later}</Button>
            <Button className="h-11" onClick={begin} disabled={!allowed.ready}>{allowed.ready ? start : '…'}</Button>
          </>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
