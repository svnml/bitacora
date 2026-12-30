// Relevo entre los contenedores y el servidor de artefactos de act. Solo se usa en local.
// 1. En Docker Desktop, los contenedores no llegan al 127.0.0.1 de tu máquina.
// 2. act 0.2.99 no entiende a upload-artifact v7 ni a download-artifact v8: rechaza el campo
//    "mime_type" y las firmas sin relleno. Se puede quitar cuando se resuelva nektos/act#6114.
const http = require('http')

const conRelleno = (url) => url.replace(/([?&]sig=)([^&=%]+)(?=&|$)/, (_, a, sig) => a + sig + '%3D'.repeat((4 - (sig.length % 4)) % 4))

http.createServer((req, res) => {
  const enviar = (cuerpo) => {
    const headers = { ...req.headers }
    if (cuerpo) { headers['content-length'] = Buffer.byteLength(cuerpo); delete headers['transfer-encoding'] }
    const destino = http.request(
      { host: 'host.docker.internal', port: 34567, method: req.method, path: conRelleno(req.url), headers },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) },
    )
    destino.on('error', (e) => { res.writeHead(502); res.end(String(e)) })
    cuerpo ? destino.end(cuerpo) : req.pipe(destino)
  }
  if (!req.url.startsWith('/twirp/') || !/json/.test(req.headers['content-type'] ?? '')) return enviar()
  const partes = []
  req.on('data', (p) => partes.push(p)).on('end', () => {
    const { mime_type, mimeType, ...resto } = JSON.parse(Buffer.concat(partes).toString() || '{}')
    enviar(JSON.stringify(resto))
  })
}).listen(34567, '127.0.0.1')
