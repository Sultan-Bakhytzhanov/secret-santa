import qrcode from 'qrcode-generator'

// QR-код как SVG: чёрные модули на белом, с тихой зоной в 4 модуля (так его читают все камеры)
export function qrSvg(text: string, margin = 4) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`
  const size = n + margin * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`
}

export default function QrCode({ text, size = 240, label }: { text: string; size?: number; label: string }) {
  return (
    <img
      className="qr-code"
      width={size}
      height={size}
      alt={label}
      src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvg(text))}
    />
  )
}
