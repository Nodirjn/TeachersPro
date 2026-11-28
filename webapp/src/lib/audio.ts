/**
 * Short pronunciation clips. Each clip is loaded once and kept in memory, so the
 * second tap plays at once; `preload` fetches clips before the student taps.
 */
const clips = new Map<string, HTMLAudioElement>()
const failed = new Set<string>()
let playing: HTMLAudioElement | null = null

function clip(url: string): HTMLAudioElement {
  let audio = clips.get(url)
  if (!audio) {
    audio = new Audio()
    audio.preload = 'auto'
    audio.src = url
    audio.load()
    clips.set(url, audio)
    if (clips.size > 120) {
      const oldest = clips.keys().next().value
      if (oldest) clips.delete(oldest)
    }
  }
  return audio
}

/** Start loading these clips now (e.g. the forms of the verb on screen). */
export function preload(urls: string[]): void {
  for (const url of urls) if (!failed.has(url)) clip(url)
}

export function speakOnDevice(text: string, rate = 0.95, lang = 'en-US'): Promise<void> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis
    if (!synth) return resolve()
    synth.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang
    u.rate = rate
    const voice = synth.getVoices().find((v) => v.lang.startsWith(lang.slice(0, 2)))
    if (voice) u.voice = voice
    u.onend = () => resolve()
    u.onerror = () => resolve()
    synth.speak(u)
    window.setTimeout(resolve, 8000)
  })
}

/** Play a clip (from memory when possible); the phone's own voice if it can't load. */
export async function playClip(
  url: string,
  fallbackText: string,
  rate = 0.95,
  lang = 'en-US',
): Promise<void> {
  playing?.pause()
  window.speechSynthesis?.cancel()
  if (!failed.has(url)) {
    const audio = clip(url)
    playing = audio
    try {
      audio.currentTime = 0
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve()
        audio.onerror = () => reject(new Error('audio'))
        audio.play().catch(reject)
      })
      return
    } catch {
      failed.add(url)
      clips.delete(url)
    }
  }
  await speakOnDevice(fallbackText, rate, lang)
}
