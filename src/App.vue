<script setup lang="ts">
import { locale, locales, setLocale, t, tp, type Locale } from './i18n'
import { ANDROID_BUILD } from './game/platform'
import { closeTopGameDialog, showGameDialog } from './game/dialog'
import { VERSUS_OPEN } from './game/features'
import { syncTrades, tradeBusy } from './game/trade-client'
import { loadFriends } from './game/friends'
import { defineAsyncComponent, computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { enableEffects, hasMusic, refreshMusicVisibility, setMusicTrack, unlockAudio } from './audio'
import { debugTap, type DebugTaps } from './game/debug'
import demoPlayerSprite from './assets/pixel/anim/r4l-car.px.webp?inline'
import demoRivalSprite from './assets/pixel/anim/deuch-car.px.webp?inline'
import demoBackdrop from './assets/pixel/anim/track-sec-bg.px.webp?inline'
import { stylesOf, type Rival, type StatKey } from './game/data'
import { carSprite, edition, editionImages } from './game/art'
import { waitForImages } from './game/asset-loading'
import { floatText, mountFx, pop, themeFx, tone, tween } from './game/fx'
import { act, buzz, exchangeAlerts, pendingSeries, notify, persist, reducedMotion, save, sound, storageWarning, systemReduced, toast } from './game/store'
import { applyTheme, theme, themeGroups, themes, unlocked, type Theme } from './game/theme'
import { cardBackOf, cardBacks } from './game/cardback'
import type { CardBackId } from './game/save'
import { glossary, glossaryOpen, glossarySections, openHelp, vHelp } from './game/help'
import MechanicGuide from './components/MechanicGuide.vue'
import ReleaseNotes from './components/ReleaseNotes.vue'
import { replayTutorial, tutorialAction } from './game/tutorial'
import BoosterView from './views/BoosterView.vue'
import SectorRun from './components/SectorRun.vue'
import TimingGauge from './components/TimingGauge.vue'
import TurnControl from './components/TurnControl.vue'
import { turnSequence, type TurnJudgment } from './game/turn'
import { turnFeedback } from './game/turn-text'
import { shiftsPerSector, timingWindow, type TimingResult } from './game/timing'
import { shiftGrade, turnGrade, type ManualFeedback, type ManualGrade } from './game/manual-feedback'
import { timingFeedback } from './game/timing-text'
import GameLogo from './components/GameLogo.vue'
import brandIcon from '../pipeline/brand/icon.svg'
import CarSheet from './views/CarSheet.vue'
import FriendsView from './views/FriendsView.vue'
import GarageView from './views/GarageView.vue'
import HomeView from './views/HomeView.vue'
import PartSheet from './views/PartSheet.vue'
import RaceView from './views/RaceView.vue'
import ShopView from './views/ShopView.vue'
import ShowroomView from './views/ShowroomView.vue'

import { dismissUpdate, offlineReady, updateAvailable, waitingWorker } from './game/offline'
import { LEGACY_KEY, newSave, readSave, SAVE_KEY } from './game/save'

type Screen = 'home' | 'shop' | 'booster' | 'garage' | 'race' | 'showroom' | 'versus' | 'friends'
type Setting = 'turnMode' | 'timingMode' | 'touchHelp' | 'sound' | 'music' | 'reducedMotion' | 'vibration' | 'friendsEnabled'

function initialScreen(): Screen {
  if (save.batch) return 'booster'
  if (save.versus?.active || (VERSUS_OPEN && new URLSearchParams(location.search).has('versus'))) return 'versus'
  if (save.duel && !save.night) return 'race'
  if (save.sealed || (save.opening && save.opening.view !== 'recap')) return 'booster'
  return 'home'
}
const VersusView = defineAsyncComponent(() => import('./views/VersusView.vue'))
const networkAvailable = ref(navigator.onLine)
function updateNetwork() { networkAvailable.value = navigator.onLine }
onMounted(() => {
  window.addEventListener('online', updateNetwork)
  window.addEventListener('offline', updateNetwork)
})
onUnmounted(() => {
  window.removeEventListener('online', updateNetwork)
  window.removeEventListener('offline', updateNetwork)
})
const screen = ref<Screen>(initialScreen())
const updateScreen = computed(() => screen.value === 'home' || screen.value === 'garage')
const updateBlock = computed(() => {
  if (save.duel || (save.night && !save.night.resting)) return t('Termine d’abord ta course.')
  if (save.sealed || (save.opening && save.opening.view !== 'recap')) return t('Termine d’abord ton booster.')
  if (tradeBusy.value) return t('Attends la fin de la synchronisation des échanges.')
  return ''
})
const applyingUpdate = ref(false)

async function applyUpdate() {
  if (!navigator.onLine || !updateScreen.value || !updateAvailable.value || updateBlock.value || applyingUpdate.value) return
  persist()
  if (storageWarning.value) return
  applyingUpdate.value = true
  const worker = waitingWorker()
  if (worker) {
    const activated = await new Promise<boolean>(resolve => {
      const workers = navigator.serviceWorker
      function finish(success: boolean) {
        clearTimeout(timeout)
        workers.removeEventListener('controllerchange', onControllerChange)
        resolve(success)
      }
      function onControllerChange() {
        if (workers.controller === worker) finish(true)
      }
      const timeout = window.setTimeout(() => finish(false), 10000)
      workers.addEventListener('controllerchange', onControllerChange)
      try { worker.postMessage('garageverse:apply-update') } catch { finish(false) }
    })
    if (!activated) {
      applyingUpdate.value = false
      return
    }
    // Une action peut avoir commencé pendant l’activation du worker.
    const canReload = computed(() => networkAvailable.value && updateScreen.value && !updateBlock.value)
    while (!canReload.value) await new Promise<void>(resolve => {
      const stop = watch(canReload, ready => {
        if (ready) { stop(); resolve() }
      })
    })
    persist()
    if (storageWarning.value) {
      applyingUpdate.value = false
      return
    }
  }
  location.reload()
}
function resumeTrades() {
  if (document.visibilityState !== 'visible' || save.preferences.friendsEnabled !== true) return
  void syncTrades().then(({ notices }) => {
    for (const notice of notices) notify(notice)
  }, cause => {
    const message = cause instanceof Error ? cause.message : t('Serveur indisponible. Réessaie dès que la connexion revient.')
    if (save.preferences.friendsEnabled === true && screen.value !== 'friends' && message !== t('Connexion nécessaire')) notify(message, 'error')
  })
  // Les demandes d'ami reçues alimentent la pastille du bouton Échanges ; une erreur ici reste silencieuse.
  if (screen.value !== 'friends') void loadFriends().then(({ list }) => {
    exchangeAlerts.friends = list.filter(friend => friend.state === 'pending' && !friend.outgoing).length
  }, () => {})
}
onMounted(() => {
  resumeTrades()
  document.addEventListener('visibilitychange', resumeTrades)
})
onUnmounted(() => document.removeEventListener('visibilitychange', resumeTrades))
watch([screen, networkAvailable, () => save.preferences.friendsEnabled], ([destination, online, enabled], [previous, wasOnline, wasEnabled]) => {
  if ((destination === 'friends' && previous !== 'friends') || (online && !wasOnline) || (enabled && !wasEnabled)) resumeTrades()
})
const settings = ref<HTMLDialogElement>()
const activeDemo = ref<'timing' | 'turn' | null>(null)
const demoImagesReady = ref(false)
let demoImageLoad: Promise<void> | undefined
const demoWindows = Array.from({ length: shiftsPerSector.ligne }, (_, shift) =>
  timingWindow('ligne', 'demo', 0, 6, 1, 0, 0, shift))
const demoSprites = { player: demoPlayerSprite, rival: demoRivalSprite }
function preloadDemoImages() {
  demoImageLoad ??= Promise.allSettled([demoBackdrop, demoPlayerSprite, demoRivalSprite].map(url => {
    const image = new Image()
    image.src = url
    return image.decode()
  })).then(() => { demoImagesReady.value = true })
}
const demoGauge = ref<InstanceType<typeof TimingGauge>>()
const demoScene = ref<HTMLElement>()
const settingsContent = ref<HTMLElement>()
const demoFeedback = ref<ManualFeedback | null>(null)
const demoStreak = ref(0)
const demoFlawless = computed(() => {
  const total = activeDemo.value === 'timing' ? demoWindows.length : demoTurns.notes.length
  return demoStreak.value === total
})
function showDemoJudgment(tag: string, grade: ManualGrade) {
  demoStreak.value = grade === 'perfect' ? demoStreak.value + 1 : 0
  demoFeedback.value = { tag: grade === 'perfect' ? t('Parfait !') : tag, grade, count: (demoFeedback.value?.count ?? 0) + 1 }
}
function demoJudgment(result: TimingResult) {
  showDemoJudgment(timingFeedback(result.zone), shiftGrade[result.zone])
}
function resetDemoFeedback() {
  demoFeedback.value = null
  demoStreak.value = 0
}
async function toggleDemo(demo: NonNullable<typeof activeDemo.value>) {
  resetDemoFeedback()
  activeDemo.value = activeDemo.value === demo ? null : demo
  if (!activeDemo.value) return
  await nextTick()
  const scene = demoScene.value
  const content = settingsContent.value
  if (!scene || !content) return
  // Garder la piste en haut de la zone défilante, même si le bouton est plus bas.
  content.scrollTop += scene.getBoundingClientRect().top - content.getBoundingClientRect().top
  demoGauge.value?.focusShift()
}
const demoTurns = turnSequence('demo', 0, 'demo', { perfect: 100, good: 230, acceptance: 410 })
const turnAttempt = ref(0)
function demoTurnJudgment(result: TurnJudgment) {
  showDemoJudgment(turnFeedback(result.outcome), turnGrade[result.outcome])
}
function replayTurns() {
  resetDemoFeedback()
  turnAttempt.value++
}
const saveFile = ref<HTMLInputElement>()
const transferMessage = ref('')
function transferFeedback(text: string, error = false) {
  transferMessage.value = text
  sound(error ? 'error' : 'collect')
  const box = settings.value?.getBoundingClientRect()
  if (box) floatText({ x: box.left + box.width / 2, y: box.top + 70 }, error ? t('Échec') : t('Sauvegarde'), error ? tone.rose : tone.cyan, 16)
}
function exportSave() {
  let url: string | undefined
  try {
    url = URL.createObjectURL(new Blob([JSON.stringify({ ...save, editionPurchase: undefined }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `garageverse-${new Date().toISOString().slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    link.remove()
    transferFeedback(t('Ta sauvegarde a été exportée.'))
  } catch { transferFeedback(t('Impossible d’exporter ta sauvegarde. Réessaie.'), true) }
  finally { if (url) setTimeout(() => URL.revokeObjectURL(url!), 1000) }
}
async function importSave(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const raw = await file.text()
    const data = JSON.parse(raw)
    const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
    if (!object(data) || data.version !== 2 || !object(data.cars) || !object(data.parts) ||
        !object(data.tickets) || !object(data.preferences) || !Array.isArray(data.lineup) ||
        !Number.isFinite(data.credits)) throw new Error('format')
    const restored = readSave(raw)
    if (!window.confirm(t('Importer cette sauvegarde ? Tu vas remplacer ta partie actuelle.'))) return
    // Écrire avant de remplacer la partie : un stockage indisponible laisse le garage intact.
    localStorage.setItem(SAVE_KEY, JSON.stringify(restored))
    Object.assign(save, { trades: undefined, tradeHistory: undefined }, restored)
    applyTheme(save.preferences.theme)
    themeFx(save.preferences.theme)
    inspected.value = null
    screen.value = initialScreen()
    transferFeedback(t('Ta sauvegarde a été importée.'))
  } catch { transferFeedback(t('Import impossible : choisis une sauvegarde GarageVerse valide et vérifie que le stockage est disponible.'), true) }
}
// Remise à zéro complète : nouvelle partie, réglages compris. Le rechargement repart d'un état propre.
function resetGame() {
  if (!window.confirm(t('Tout remettre à zéro ? Voitures, pièces, crédits, progression et réglages seront effacés. Exporte ta sauvegarde avant si tu veux la garder.'))) return
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(newSave()))
    localStorage.removeItem(LEGACY_KEY)
    location.reload()
  } catch { transferFeedback(t('Remise à zéro impossible : le stockage du navigateur est indisponible.'), true) }
}
type SettingsTab = 'parameters' | 'themes' | 'help'
const settingsTab = ref<SettingsTab>('parameters')
const settingsTabs: { id: SettingsTab; label: string }[] = [
  { id: 'parameters', label: t('Paramètres') }, { id: 'themes', label: t('Thèmes') }, { id: 'help', label: t('Aide') },
]
function showSettings(tab: SettingsTab = 'parameters') {
  openHelp.value = null
  showGameDialog(settings.value)
  selectSettingsTab(tab)
}
function selectSettingsTab(tab: SettingsTab) {
  if (tab === 'parameters') preloadDemoImages()
  else activeDemo.value = null
  settingsTab.value = tab
  settingsContent.value?.scrollTo(0, 0)
}
function settingsTabKey(event: KeyboardEvent, index: number) {
  const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : -1
  if (next < 0) return
  event.preventDefault()
  const tab = settingsTabs[next]!
  selectSettingsTab(tab.id)
  document.getElementById('settings-tab-' + tab.id)?.focus()
}
let debugTaps: DebugTaps = { count: 0, lastTap: null }
function brandClick() {
  go('home')
  // Raccourci de test, actif aussi dans le jeu publié : 14 appuis rapides sur le logo.
  const result = debugTap(debugTaps, performance.now())
  debugTaps = result.state
  if (result.triggered && !save.versus) { act(s => { s.credits += 1000 }, 'Debug : +1 000 crédits'); sound('debugCredits') }
}
// Showroom caché : 7 appuis rapides sur le numéro de version, en bas des Réglages.
let showroomTaps: DebugTaps = { count: 0, lastTap: null }
function versionTap() {
  const result = debugTap(showroomTaps, performance.now(), 7)
  showroomTaps = result.state
  if (!result.triggered) return
  settings.value?.close()
  go('showroom')
  sound('legend')
}
const bubble = ref<HTMLElement>()
const sheet = ref<HTMLDialogElement>()
const loadingSheet = ref(false)
let inspection = 0
let sheetLoading: AbortController | undefined
const inspected = ref<{ kind: 'car' | 'part'; id: string; circuit?: Rival['circuit']; suggestedStat?: StatKey; showCard?: boolean; showWorkshop?: boolean } | null>(null)
const tabs: { id: Screen; label: string; icon: string }[] = [
  // Tracés 24 × 24 : maison, sachet de cartes, porte de garage, drapeau à damier.
  { id: 'home', label: t('Accueil'), icon: 'M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10M10 19.5v-5h4v5' },
  { id: 'shop', label: t('Boosters'), icon: 'M6 3.5h12v17H6zM6 7h12M6 17h12M12 9.8l.9 1.8 2 .3-1.5 1.4.4 2-1.8-.9-1.8.9.4-2-1.5-1.4 2-.3z' },
  { id: 'garage', label: t('Garage'), icon: 'M3 20V9.5L12 4l9 5.5V20M6.5 20v-8h11v8M6.5 14.7h11M6.5 17.4h11' },
  { id: 'race', label: t('Course'), icon: 'M5 21V3.5M5 4.5h14v9H5M9.7 4.5v9M14.3 4.5v9M5 9h14' },
]

watch(() => save.batch?.id ?? save.opening?.collected, collected => { if (collected) tutorialAction(0, 2) })
watch(() => save.preferences.sound, enableEffects, { immediate: true })
watch(
  () => save.preferences.music && hasMusic ? (screen.value === 'race' && save.duel ? 'race' : 'garage') : undefined,
  setMusicTrack,
  { immediate: true },
)

// Crédits : le compteur défile et un montant flottant signale chaque gain ou dépense.
const fx = ref<HTMLCanvasElement>()
const wallet = ref<HTMLElement>()
const shownCredits = ref(save.credits)
const creditMove = ref<'gain' | 'spend' | null>(null)
let stopCredits = () => {}
watch(() => save.credits, (now, before) => {
  stopCredits()
  const delta = now - before
  creditMove.value = delta > 0 ? 'gain' : 'spend'
  floatText({ x: (wallet.value?.getBoundingClientRect().left ?? 0) + 30, y: (wallet.value?.getBoundingClientRect().bottom ?? 40) + 22 },
    `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`, delta > 0 ? tone.gold : tone.rose, 18)
  if (delta > 0) sound('coin')
  pop(wallet.value, 1.18)
  stopCredits = tween(shownCredits.value, now, 600, v => { shownCredits.value = v }, () => { creditMove.value = null })
})

function onAudioGesture() {
  if (save.preferences.sound || (hasMusic && save.preferences.music)) unlockAudio()
}

function onControlClick(event: MouseEvent) {
  onAudioGesture()
  if (!(event.target instanceof Element)) return
  const control = event.target.closest('button, [role="radio"], label:is(.setting, .theme-option, .nitro-toggle, .missing-toggle) input')
  if (control && !control.matches(':disabled, [aria-disabled="true"]')) { sound('tap'); buzz(6) }
}

onMounted(() => {
  document.addEventListener('click', closeHelp)
  document.addEventListener('click', onControlClick, true)
  document.addEventListener('pointerup', onAudioGesture, true)
  document.addEventListener('keydown', onAudioGesture, true)
  document.addEventListener('visibilitychange', refreshMusicVisibility)
  document.addEventListener('keydown', onKey, true)
  addEventListener('scroll', onScroll, true)
  addEventListener('resize', onResize)
  if (fx.value) mountFx(fx.value)
})

// L'écran Échanges s'ouvre depuis l'accueil ou le garage : son bouton de retour y ramène.
const friendsFrom = ref<'home' | 'garage'>('garage')
function cancelInspection() {
  inspection++
  sheetLoading?.abort()
  sheetLoading = undefined
  loadingSheet.value = false
}

function go(destination: Screen) {
  cancelInspection()
  if (screen.value === 'booster' && destination !== 'booster' && save.batch) {
    save.batch = undefined
    persist()
  }
  toast.value = null
  if (destination === 'friends' && (screen.value === 'home' || screen.value === 'garage')) friendsFrom.value = screen.value
  if (destination === 'shop' || destination === 'booster') tutorialAction(0, 1)
  if (destination === 'race') tutorialAction(2, 3)
  if (screen.value === 'versus' && destination !== 'versus') {
    const url = new URL(location.href)
    url.searchParams.delete('versus')
    history.replaceState(history.state, '', url)
  }
  screen.value = destination
  if (destination !== 'friends') window.scrollTo(0, 0)
  void nextTick(() => {
    if (destination === 'friends' && screen.value === destination) window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
  })
}

if (ANDROID_BUILD) {
  let disposed = false
  let removeBackListener: (() => Promise<void>) | undefined
  onMounted(async () => {
    const { Capacitor } = await import('@capacitor/core')
    if (disposed || !Capacitor.isNativePlatform()) return
    const { App } = await import('@capacitor/app')
    if (disposed) return
    const listener = await App.addListener('backButton', () => {
      if (disposed) return
      if (openHelp.value) { dismissHelp(true); return }
      if (closeTopGameDialog()) return

      const racing = Boolean(save.duel || save.night)
      const opening = Boolean(save.sealed || save.batch || (save.opening && !save.opening.collected))
      const exchanging = tradeBusy.value || Object.values(save.trades ?? {}).some(trade => trade.state === 'transit')
      const versus = Boolean(save.versus?.active)
      // Garde l'écran actif monté pour préserver aussi les animations et les contrôles en cours.
      if ((screen.value === 'race' && racing) || (screen.value === 'booster' && opening)
        || (screen.value === 'friends' && exchanging) || (screen.value === 'versus' && versus)) return
      if (screen.value !== 'home') { go('home'); return }
      if (racing || opening || exchanging || versus) return
      void App.exitApp()
    })
    if (disposed) await listener.remove()
    else removeBackListener = () => listener.remove()
  })
  onUnmounted(() => {
    disposed = true
    void removeBackListener?.()
  })
}

async function inspect(kind: 'car' | 'part', id: string, circuit?: Rival['circuit'], suggestedStat?: StatKey, showWorkshop?: boolean) {
  const previous = sheetLoading
  sheetLoading = undefined
  const request = ++inspection
  loadingSheet.value = kind === 'car'
  if (kind === 'car') {
    sheetLoading = new AbortController()
    const images = waitForImages([
      carSprite(id),
      ...editionImages(edition(id, save.cars[id]?.shown)),
      ...stylesOf(id).flatMap(style => editionImages(edition(id, style))),
    ], sheetLoading.signal)
    previous?.abort()
    await images
    if (request !== inspection) return
    sheetLoading = undefined
    loadingSheet.value = false
  } else previous?.abort()
  inspected.value = { kind, id, circuit, suggestedStat, showWorkshop, showCard: screen.value === 'booster' || (screen.value === 'garage' && !circuit && !suggestedStat) }
  showGameDialog(sheet.value)
  sheet.value?.scrollTo(0, 0)
}

// Plein écran : API Fullscreen (Android, ordinateur) ; sur iPhone, seule l'app ajoutée à l'écran d'accueil s'ouvre sans barre.
const installed = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const canFullscreen = document.fullscreenEnabled
const fullscreen = ref(Boolean(document.fullscreenElement))
document.addEventListener('fullscreenchange', () => { fullscreen.value = Boolean(document.fullscreenElement) })

async function toggleFullscreen() {
  if (!canFullscreen) { showSettings(); return }
  try {
    if (document.fullscreenElement) return await document.exitFullscreen()
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    await (window.screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('portrait').catch(() => {})
  } catch {
    // Le navigateur peut refuser sans geste utilisateur valide : on reste en fenêtre.
  }
}

// Version du jeu (semver), lue dans package.json au build et affichée en bas des Réglages.
const appVersion = __APP_VERSION__
const releaseNotes = ref<InstanceType<typeof ReleaseNotes>>()
function showReleaseNotes() {
  settings.value?.close()
  releaseNotes.value?.openAll()
}
// Liste des Réglages rangée par groupes ; chaque thème n'apparaît qu'une fois.
const themeLists = themeGroups.map(group => ({ title: group.title, items: themes.filter(th => group.ids.includes(th.id)) }))
const expandedGroups = ref<string[]>([themeLists.find(group => group.items.some(th => th.id === theme.value))!.title])
function toggleThemeGroup(title: string) {
  expandedGroups.value = expandedGroups.value.includes(title) ? expandedGroups.value.filter(open => open !== title) : [...expandedGroups.value, title]
}
// Un thème débloqué en cours de partie est annoncé une fois.
const openThemes = computed(() => themes.filter(th => unlocked(save, th.id)).map(th => th.id))
watch(openThemes, (now, before) => {
  const fresh = themes.find(th => now.includes(th.id) && !before.includes(th.id))
  if (fresh) setTimeout(() => { notify(t('Thème « {name} » débloqué dans les Réglages', { name: t(fresh.name) })); sound('legend') }, 2700)
})

// Aide rapide : la bulle passe au premier plan (au-dessus des fiches ouvertes) et se ferme au toucher suivant.
const helpEntry = computed(() => openHelp.value && glossary[openHelp.value.key])
const bubbleStyle = computed(() => {
  const at = openHelp.value
  if (!at) return undefined
  const half = Math.min(150, innerWidth * 0.45)
  return {
    left: `${Math.min(Math.max(at.x, half + 8), innerWidth - half - 8)}px`,
    ...(at.above ? { bottom: `${Math.max(8, innerHeight - at.y + 8)}px`, top: 'auto' } : { top: `${Math.max(8, at.y + 8)}px`, bottom: 'auto' }),
    maxHeight: `${Math.max(120, (at.above ? at.y : innerHeight - at.y) - 24)}px`,
  }
})
// Dans une fiche ouverte, la bulle se place dans la fiche : sinon le dialogue modal la rendrait inerte.
const bubbleHost = computed(() => openHelp.value?.from.closest('dialog[open]') ?? 'body')
// Attendre que la bulle ait rejoint la fiche ou la page avant de l'afficher.
watch(openHelp, async value => {
  await nextTick()
  const el = bubble.value as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | undefined
  if (!el?.showPopover) return
  try { if (value) { el.hidePopover!(); el.showPopover() } else el.hidePopover!() } catch { /* déjà dans l'état voulu */ }
})
function closeHelp(event: Event) {
  if (openHelp.value && !bubble.value?.contains(event.target as Node)) openHelp.value = null
}
function dismissHelp(focus = false) {
  const from = openHelp.value?.from
  openHelp.value = null
  if (focus) from?.focus()
}
const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && openHelp.value) { event.preventDefault(); dismissHelp(true) } }
const onScroll = (event: Event) => { if (!bubble.value?.contains(event.target as Node)) openHelp.value = null }
const onResize = () => { openHelp.value = null }
onUnmounted(() => {
  document.removeEventListener('click', closeHelp)
  document.removeEventListener('click', onControlClick, true)
  document.removeEventListener('pointerup', onAudioGesture, true)
  document.removeEventListener('keydown', onAudioGesture, true)
  document.removeEventListener('visibilitychange', refreshMusicVisibility)
  setMusicTrack()
  document.removeEventListener('keydown', onKey, true)
  removeEventListener('scroll', onScroll, true)
  removeEventListener('resize', onResize)
})
function showLexicon() {
  openHelp.value = null
  glossaryOpen.value = true
}
watch(glossaryOpen, open => { if (open) { showSettings('help'); glossaryOpen.value = false } })

function chooseTheme(id: Theme) {
  if (id === theme.value || !unlocked(save, id)) return
  save.preferences.theme = id
  applyTheme(id)
  themeFx(id)
  persist()
}

// Dos des cartes : quatre au choix, l'Autoroute par défaut.
const currentBack = computed(() => cardBackOf(save.preferences.cardBack).id)
function chooseCardBack(id: CardBackId) {
  if (id === currentBack.value) return
  save.preferences.cardBack = id
  persist()
}

function toggleSetting(key: Setting) {
  save.preferences[key] = !save.preferences[key]
  if (save.preferences[key] && (key === 'music' || key === 'sound')) onAudioGesture()
  persist()
  if (key === 'friendsEnabled' && save.preferences.friendsEnabled) settings.value?.close()
}

watch(() => save.preferences.friendsEnabled, enabled => {
  if (!enabled && screen.value === 'friends') go('garage')
})
</script>

<template>
  <div class="app-shell" :class="{ 'motion-reduced': reducedMotion }">
    <div class="sky" aria-hidden="true"><div class="sky-grid"></div></div>
    <header class="topbar">
      <button class="brand" type="button" :aria-label="t('GarageVerse, accueil')" @click="brandClick">
        <img class="brand-icon" :src="brandIcon" alt="" /><GameLogo v-if="theme === 'neon'" size="bar" :animate="false" /><span v-else>GARAGE<span class="brand-accent">VERSE</span></span>
      </button>
      <div class="wallet">
        <span ref="wallet" class="credits" :class="creditMove" :aria-label="tp('{n} crédit', '{n} crédits', save.credits)"><span aria-hidden="true">₡ {{ shownCredits }}</span></span>
        <button v-if="!installed" type="button" class="settings-button fullscreen-button" :aria-label="fullscreen ? t('Quitter le plein écran') : t('Plein écran')"
          :aria-pressed="fullscreen" @click="toggleFullscreen">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path v-if="fullscreen" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/><path v-else d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>
          </svg>
        </button>
        <button type="button" class="settings-button" :aria-label="t('Réglages')" @click="showSettings()">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 3v6m8 0v6m-6 0v6"/></svg>
        </button>
      </div>
    </header>

    <p v-if="storageWarning" class="storage-warning" role="alert">{{ t('La sauvegarde locale est indisponible. La collection peut être perdue au rechargement.') }}</p>

    <aside v-if="!ANDROID_BUILD && networkAvailable && updateScreen && (updateAvailable || applyingUpdate)" class="update-banner" aria-live="polite">
      <span>{{ t('Mise à jour disponible') }}</span>
      <div class="update-actions">
        <button type="button" class="button primary small" :disabled="Boolean(updateBlock) || applyingUpdate" @click="applyUpdate">{{ t('Mettre à jour') }}</button>
        <button type="button" class="button quiet small" :disabled="applyingUpdate" @click="dismissUpdate">{{ t('Plus tard') }}</button>
      </div>
      <small v-if="updateBlock">{{ updateBlock }}</small>
    </aside>

    <MechanicGuide />
    <ReleaseNotes ref="releaseNotes" :ready="true" />

    <HomeView v-if="screen === 'home'" @go="go" />
    <ShopView v-else-if="screen === 'shop'" @open="go('booster')" />
    <BoosterView v-else-if="screen === 'booster'" @garage="go('garage')" @shop="go('shop')" @inspect="inspect" />
    <GarageView v-else-if="screen === 'garage'" @inspect="inspect" @friends="go('friends')" />
    <FriendsView v-else-if="screen === 'friends' && save.preferences.friendsEnabled" :online="networkAvailable" :from="friendsFrom" @back="go(friendsFrom)" />
    <ShowroomView v-else-if="screen === 'showroom'" @close="go('home')" />
    <main v-else-if="screen === 'versus'" class="race">
      <VersusView v-if="networkAvailable" @back="go('home')" />
      <section v-else>
        <button class="button quiet" @click="go('home')">{{ t('← Accueil') }}</button>
        <h1>Versus</h1><p role="status">{{ t('Connexion nécessaire') }}</p>
      </section>
    </main>
    <RaceView v-else @inspect="inspect" @go="go" />

    <nav class="tabbar" :aria-label="t('Navigation principale')">
      <button v-for="tab in tabs" :key="tab.id" type="button" :aria-current="screen === tab.id || (tab.id === 'home' && screen === 'versus') || (tab.id === 'shop' && screen === 'booster') || (tab.id === 'garage' && screen === 'friends') ? 'page' : undefined"
        @click="go(tab.id)">
        <span class="tab-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path :d="tab.icon" /></svg></span>{{ tab.label }}
        <span v-if="tab.id === 'garage' && pendingSeries.length" class="tab-dot" :aria-label="t('Récompense de série à récupérer')"></span>
        <span v-if="tab.id === 'race' && save.duel" class="tab-dot" :aria-label="t('course en cours')"></span>
      </button>
    </nav>

    <canvas ref="fx" class="fx-canvas" aria-hidden="true"></canvas>
    <div v-if="toast" :key="toast.text" class="toast" :class="toast.tone" role="status">{{ toast.text }}</div>
    <div v-if="loadingSheet && !inspected" class="toast sheet-loading-toast" role="status">{{ t('Chargement des images…') }}</div>

    <Teleport :to="bubbleHost">
    <div ref="bubble" popover="manual" class="help-bubble" :style="bubbleStyle" role="dialog" :aria-label="t('Explication')">
      <template v-if="helpEntry">
        <button type="button" class="help-close" :aria-label="t('Fermer l’explication')" @click="dismissHelp(true)">×</button>
        <b>{{ t(helpEntry.term) }}</b>
        <p>{{ t(helpEntry.text) }}</p>
        <button type="button" class="link" @click="showLexicon">{{ t('Tout le lexique') }}</button>
      </template>
    </div>
    </Teleport>

    <dialog ref="settings" class="modal settings-modal" :aria-label="t('Réglages')" @close="activeDemo = null">
      <form method="dialog"><button class="close-modal" :aria-label="t('Fermer les réglages')">×</button></form>
      <h2>{{ t('Réglages') }}</h2>
      <div class="settings-tabs" role="tablist" :aria-label="t('Réglages')">
        <button v-for="(tab, index) in settingsTabs" :id="'settings-tab-' + tab.id" :key="tab.id" type="button" role="tab"
          :aria-selected="settingsTab === tab.id" :aria-controls="'settings-panel-' + tab.id" :tabindex="settingsTab === tab.id ? 0 : -1"
          @click="selectSettingsTab(tab.id)" @keydown="settingsTabKey($event, index)">{{ tab.label }}</button>
      </div>
      <div id="settings-content" ref="settingsContent" class="settings-content">
        <div v-show="settingsTab === 'parameters'" id="settings-panel-parameters" role="tabpanel" aria-labelledby="settings-tab-parameters">
          <label class="setting"><span>{{ t('Échanges entre amis (expérimental)') }}</span><input type="checkbox"
            :checked="save.preferences.friendsEnabled === true" @change="toggleSetting('friendsEnabled')" /></label>
          <fieldset class="language-picker">
            <legend>{{ t('Langue') }}</legend>
            <label v-for="l in locales" :key="l.id" class="setting"><span :lang="l.id">{{ l.name }}</span>
              <input type="radio" name="language" :value="l.id" :checked="locale === l.id" @change="setLocale(l.id as Locale)" /></label>
          </fieldset>
          <label class="setting"><span>{{ t('Mode timing (expérimental)') }}</span><input type="checkbox" :checked="save.preferences.timingMode" @change="toggleSetting('timingMode')" /></label>
          <label class="setting"><span>{{ t('Direction dans les virages (expérimental)') }}</span><input type="checkbox"
            :checked="save.preferences.timingMode && save.preferences.turnMode" :disabled="!save.preferences.timingMode" @change="toggleSetting('turnMode')" /></label>
          <button type="button" class="button ghost wide" :aria-expanded="activeDemo === 'timing'" :disabled="!demoImagesReady"
            @click="toggleDemo('timing')">{{ t('Démo du passage de vitesses') }}</button>
          <button type="button" class="button ghost wide" :aria-expanded="activeDemo === 'turn'"
            @click="toggleDemo('turn')">{{ t('Démo des virages') }}</button>
          <div v-if="activeDemo === 'timing'" ref="demoScene" class="settings-timing-demo">
            <SectorRun live="sec" demo :step="0" :running="false" :arts="demoSprites"
              :sprites="demoSprites" :backdrop="demoBackdrop" :feedback="demoFeedback" :streak="demoStreak" :flawless="demoFlawless" tappable @tap="demoGauge?.tapScene($event)">
              <TimingGauge ref="demoGauge" :windows="demoWindows" demo @judgment="demoJudgment" @restart="resetDemoFeedback" />
            </SectorRun>
          </div>
          <div v-else-if="activeDemo === 'turn'" ref="demoScene" class="settings-timing-demo">
            <SectorRun :key="turnAttempt" live="sec" demo :step="0" :running="false" :arts="demoSprites"
              :sprites="demoSprites" :backdrop="demoBackdrop" :feedback="demoFeedback" :streak="demoStreak" :flawless="demoFlawless">
              <TurnControl :sequence="demoTurns" demo @judgment="demoTurnJudgment" />
            </SectorRun>
            <button type="button" class="button quiet wide turn-replay" @click="replayTurns">{{ t('Rejouer la séquence') }}</button>
          </div>
          <button type="button" class="button ghost" @click="replayTutorial(); settings?.close(); sheet?.close(); go('home')">{{ t('Revoir le tutoriel') }}</button>
          <section class="save-transfer" :aria-label="t('Sauvegarde')">
            <p v-if="offlineReady"><span v-help="'offline'">{{ t('Disponible hors ligne') }}</span></p>
            <p><span v-help="'exportSave'">{{ t('Export de sauvegarde') }}</span> · <span v-help="'importSave'">{{ t('Import de sauvegarde') }}</span></p>
            <button type="button" class="button ghost" @click="exportSave">{{ t('Exporter la sauvegarde') }}</button>
            <button type="button" class="button ghost" @click="saveFile?.click()">{{ t('Importer une sauvegarde') }}</button>
            <input ref="saveFile" type="file" accept=".json,application/json" hidden @change="importSave" />
            <button type="button" class="button quiet" @click="resetGame">{{ t('Réinitialiser la partie') }}</button>
            <p v-if="transferMessage" role="status">{{ transferMessage }}</p>
          </section>
          <label v-if="hasMusic" class="setting"><span>{{ t('Musique') }}</span><input type="checkbox" :checked="save.preferences.music" @change="toggleSetting('music')" /></label>
          <label class="setting"><span>{{ t('Bruitages') }}</span><input type="checkbox" :checked="save.preferences.sound" @change="toggleSetting('sound')" /></label>
          <label class="setting"><span>{{ t('Mouvement réduit') }}</span><input type="checkbox" :checked="reducedMotion" :disabled="systemReduced" @change="toggleSetting('reducedMotion')" /></label>
          <p v-if="systemReduced" class="setting-note">{{ t('Activé dans les réglages du système.') }}</p>
          <label class="setting"><span>{{ t('Aide en touchant les mots soulignés') }}</span><input type="checkbox" :checked="save.preferences.touchHelp !== false" @change="toggleSetting('touchHelp')" /></label>
          <label class="setting"><span>{{ t('Vibrations') }}</span><input type="checkbox" :checked="save.preferences.vibration" @change="toggleSetting('vibration')" /></label>
          <label v-if="canFullscreen && !installed" class="setting"><span>{{ t('Plein écran') }}</span><input type="checkbox" :checked="fullscreen" @change="toggleFullscreen" /></label>
          <p v-else-if="!installed" class="setting-note">{{ t('Plein écran sur iPhone : dans Safari, touche Partager puis « Sur l’écran d’accueil », et lance GarageVerse depuis son icône.') }}</p>
          <p class="setting-note app-version"><span @click="versionTap">GarageVerse v{{ appVersion }}</span> · <button type="button" class="link" @click="showReleaseNotes">{{ t('Notes de version') }}</button></p>
        </div>
        <div v-show="settingsTab === 'themes'" id="settings-panel-themes" role="tabpanel" aria-labelledby="settings-tab-themes">
          <fieldset class="theme-picker">
            <legend>{{ t('Thème') }}</legend>
            <div v-for="(group, groupIndex) in themeLists" :key="group.title" class="theme-group" role="group" :aria-label="t(group.title)">
              <h3 class="theme-group-title"><button type="button" :aria-expanded="expandedGroups.includes(group.title)" :aria-controls="'theme-group-' + groupIndex" @click="toggleThemeGroup(group.title)">{{ t(group.title) }} <span aria-hidden="true">{{ expandedGroups.includes(group.title) ? '⌄' : '›' }}</span></button></h3>
              <div v-show="expandedGroups.includes(group.title)" :id="'theme-group-' + groupIndex" class="theme-group-items">
              <label v-for="th in group.items" :key="th.id" class="theme-option" :class="{ chosen: theme === th.id, locked: !unlocked(save, th.id) }">
                <input type="radio" name="theme" :value="th.id" :checked="theme === th.id" :disabled="!unlocked(save, th.id)" @change="chooseTheme(th.id)" />
                <span class="theme-swatch" aria-hidden="true"><i v-for="c in th.swatch" :key="c" :style="{ background: c }"></i></span>
                <span class="theme-text"><b>{{ t(th.name) }}</b>
                  <small v-if="!unlocked(save, th.id) && th.unlock" class="theme-goal">🔒 {{ t(th.unlock.goal) }} · {{ th.unlock.progress(save).join(' / ') }}</small>
                </span>
              </label>
              </div>
            </div>
          </fieldset>
          <fieldset class="back-picker">
            <legend>{{ t('Dos des cartes') }}</legend>
            <label v-for="b in cardBacks" :key="b.id" class="back-option" :class="{ chosen: currentBack === b.id }">
              <input type="radio" name="cardback" :value="b.id" :checked="currentBack === b.id" @change="chooseCardBack(b.id)" />
              <span class="back-thumb" :style="{ backgroundImage: `url(${b.art})` }" aria-hidden="true"></span>
              <span>{{ t(b.name) }}</span>
            </label>
          </fieldset>
        </div>
        <div v-show="settingsTab === 'help'" id="settings-panel-help" role="tabpanel" aria-labelledby="settings-tab-help">
          <h2>{{ t('Lexique') }}</h2>
          <p class="lexicon-intro">{{ t('Touche un mot souligné en pointillé, partout dans le jeu, pour voir son explication.') }}</p>
          <section v-for="section in glossarySections" :key="section.title" class="lexicon-section">
            <h3>{{ t(section.title) }}</h3>
            <dl><template v-for="key in section.keys" :key="key"><dt>{{ t(glossary[key].term) }}</dt><dd>{{ t(glossary[key].text) }}</dd></template></dl>
          </section>
        </div>
      </div>
    </dialog>

    <dialog ref="sheet" class="modal sheet-modal" :aria-label="inspected?.kind === 'car' ? t('Fiche voiture') : t('Fiche pièce')" @close="cancelInspection(); inspected = null">
      <form method="dialog"><button class="close-modal" :aria-label="t('Fermer')">×</button></form>
      <div v-if="loadingSheet" class="toast" role="status">{{ t('Chargement des images…') }}</div>
      <CarSheet v-if="inspected?.kind === 'car'" :id="inspected.id" :circuit="inspected.circuit" :suggested-stat="inspected.suggestedStat" :show-card="inspected.showCard" :show-workshop="inspected.showWorkshop"
        :key="`c-${inspected.id}`" @open="id => inspect('car', id)" @close="sheet?.close()" />
      <PartSheet v-else-if="inspected?.kind === 'part'" :id="inspected.id" :key="`p-${inspected.id}`" @open="(id, stat) => inspect('car', id, undefined, stat)" />
    </dialog>
  </div>
</template>

<style scoped>
.toast + .sheet-loading-toast { bottom: calc(150px + env(safe-area-inset-bottom)); }
.update-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  max-width: 1088px;
  margin: 8px auto 0;
  width: calc(100% - 32px);
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.update-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.update-banner small { flex-basis: 100%; }
.turn-replay { margin-top: 8px; }
</style>
