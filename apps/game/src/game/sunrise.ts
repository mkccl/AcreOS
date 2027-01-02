import * as T from 'three'

const haze = '#ffae80'
const skyWidth = 1024
const skyHeight = 384

// Only use the strip of sky above the illustrated tractor. Blend the far
// edge into the same haze used by the 3D terrain.
export async function sunriseView() {
  const image = await new T.ImageLoader().loadAsync('/menu/sunset.png')
  const sky = document.createElement('canvas')
  sky.width = skyWidth
  sky.height = skyHeight
  const ctx = sky.getContext('2d')!
  ctx.drawImage(image, 480, 150, 730, 275, 0, 0, sky.width, sky.height)
  const fade = ctx.createLinearGradient(0, 315, 0, sky.height)
  fade.addColorStop(0, haze + '00')
  fade.addColorStop(1, haze)
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, sky.width, sky.height)
  const background = new T.CanvasTexture(sky)
  background.colorSpace = T.SRGBColorSpace
  return sunriseCamera(background)
}

export function sunriseCamera(background: T.Texture) {
  const fog = new T.Fog(haze)
  const camera = new T.PerspectiveCamera(42, 1, 0.1, 350)
  const target = new T.Vector3()
  return {
    background,
    fog,
    // Use the existing orbit controls so toggling the grid keeps the same
    // target, azimuth and zoom. Rise above buildings as the player zooms out.
    follow(
      center: T.Vector3,
      angle: number,
      pitchDelta: number,
      zoom: number,
      aspect: number,
      framingAspect = aspect,
      lift = 0,
    ) {
      const tilt = T.MathUtils.clamp(0.19 - pitchDelta + 1.45 * Math.max(0, 1 - zoom), 0.1, 1.5)
      const distance = Math.max(16, 19 / framingAspect) / zoom
      fog.near = distance + Math.max(6, distance * 0.4)
      fog.far = fog.near + 90
      camera.near = Math.max(0.1, distance * 0.1 - 2)
      camera.far = fog.far + 10
      target.copy(center)
      target.y = 2
      camera.position.setFromSphericalCoords(distance, Math.PI / 2 - tilt, angle).add(target)
      camera.lookAt(target)
      // Shift the lens to raise the picture without tilting the horizon.
      camera.setViewOffset(aspect, 1, 0, lift, aspect, 1)
      // Match the projected horizon without stretching the sun on narrow screens.
      const horizon =
        0.5 + lift + Math.tan(tilt) / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
      const width = Math.min(1, aspect * 0.8)
      background.repeat.set(width, ((width / aspect) * skyWidth) / skyHeight)
      background.offset.set((1 - width) * 0.67, -horizon * background.repeat.y)
      return camera
    },
  }
}
