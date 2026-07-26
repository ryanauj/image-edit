const cache = new Map<string, HTMLImageElement>()
const pending = new Map<string, Promise<HTMLImageElement>>()

export function getImage(src: string): HTMLImageElement | undefined {
  return cache.get(src)
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = cache.get(src)
  if (cached && cached.complete) return Promise.resolve(cached)
  const inFlight = pending.get(src)
  if (inFlight) return inFlight
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      cache.set(src, img)
      pending.delete(src)
      resolve(img)
    }
    img.onerror = () => {
      pending.delete(src)
      reject(new Error('Failed to load image'))
    }
    img.src = src
  })
  pending.set(src, promise)
  return promise
}
