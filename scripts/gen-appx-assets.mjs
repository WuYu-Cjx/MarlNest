// Generates the MSIX tile assets from build/icon.png into build/appx/.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const src = path.join(root, 'build', 'icon.png')
const outDir = path.join(root, 'build', 'appx')
const bg = { r: 11, g: 18, b: 32, alpha: 1 } // #0B1220

fs.mkdirSync(outDir, { recursive: true })

const square = async (name, size) => {
  await sharp(src)
    .resize(size, size, { fit: 'contain', background: { ...bg, alpha: 0 } })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(outDir, name))
}

const wide = async (name, width, height, iconSize) => {
  const icon = await sharp(src)
    .resize(iconSize, iconSize, { fit: 'contain', background: { ...bg, alpha: 0 } })
    .png()
    .toBuffer()
  await sharp({ create: { width, height, channels: 4, background: bg } })
    .composite([
      {
        input: icon,
        left: Math.round((width - iconSize) / 2),
        top: Math.round((height - iconSize) / 2)
      }
    ])
    .png()
    .toFile(path.join(outDir, name))
}

await square('StoreLogo.png', 50)
await square('Square44x44Logo.png', 44)
await square('Square150x150Logo.png', 150)
await square('SmallTile.png', 71)
await square('LargeTile.png', 310)
await wide('Wide310x150Logo.png', 310, 150, 126)

console.log('appx assets written:', fs.readdirSync(outDir).join(', '))
