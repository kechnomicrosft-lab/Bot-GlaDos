export const REQUEST_TIMEOUT = 35_000

export async function requestJson(fetchImpl, url, { method = 'POST', headers = {}, body, signal, label = 'Service', timeout = REQUEST_TIMEOUT, responseType = 'json' } = {}) {
  const response = await fetchImpl(url, {
    method,
    redirect: 'error',
    headers,
    body,
    signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]),
  })
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {})
    const error = new Error(label + ' HTTP ' + response.status)
    error.code = 'Http' + response.status
    throw error
  }
  return response[responseType]()
}

export function pcmToWav(pcm, sampleRate = 16000) {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}
