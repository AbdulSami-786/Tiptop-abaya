/** Browser-side preparation of the payment screenshot: checks it is a real JPG/PNG and makes it small enough to send. */
export interface Screenshot {
  name: string
  type: 'image/jpeg'
  /** base64, without the "data:" prefix */
  data: string
}

const MAX_FILE_BYTES = 15 * 1024 * 1024
const MAX_SIDE = 1600
/** well under the server limit (2,000,000) and the hosting limit for one request */
const MAX_BASE64_CHARS = 1_500_000

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('We could not read this picture. Please choose another JPG or PNG screenshot.'))
    }
    img.src = url
  })
}

/** Rejects with a message that can be shown to the customer. */
export async function prepareScreenshot(file: File): Promise<Screenshot> {
  if (!['image/jpeg', 'image/jpg', 'image/png'].includes(file.type))
    throw new Error('Please upload a JPG, JPEG or PNG picture.')
  if (file.size > MAX_FILE_BYTES) throw new Error('This picture is too large. Please use one under 15 MB.')

  const img = await loadImage(file)
  let scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  for (let attempt = 0; attempt < 4; attempt++, scale *= 0.7) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) break
    ctx.fillStyle = '#fff' // transparent PNGs would turn black in a JPG
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.82).split(',')[1] ?? ''
    if (data && data.length <= MAX_BASE64_CHARS) return { name: file.name, type: 'image/jpeg', data }
  }
  throw new Error('We could not prepare this picture. Please try another screenshot.')
}
