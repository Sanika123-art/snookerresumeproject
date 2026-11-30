const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5001').replace(/\/$/, '')
const USE_MOCK = (import.meta.env.VITE_USE_MOCK ?? 'false') === 'true'

async function readJson(response) {
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error([data?.error, data?.details].filter(Boolean).join(': ') || 'Request failed')
  return data
}

export const api = {
  useMock: USE_MOCK,

  async analyzeVideo(formData, onProgress) {
    if (USE_MOCK) return Promise.resolve({ analysis: null })
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_URL}/api/upload`)
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.('uploading', Math.round((event.loaded / event.total) * 100))
      }
      xhr.upload.onload = () => onProgress?.('processing')
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText)
          xhr.status >= 200 && xhr.status < 300
            ? resolve(data)
            : reject(new Error([data.error, data.details].filter(Boolean).join(': ') || 'Upload failed'))
        } catch {
          reject(new Error('Invalid server response'))
        }
      }
      xhr.onerror = () => reject(new Error('Network error'))
      onProgress?.('uploading', 0)
      xhr.send(formData)
    })
  },

  async getMatches() {
    if (USE_MOCK) return []
    return readJson(await fetch(`${API_URL}/api/matches`))
  },

  async getEvaluation() {
    if (USE_MOCK) return { rows: [], available: false }
    return readJson(await fetch(`${API_URL}/api/evaluation`))
  },

  async getMatch(id) {
    if (USE_MOCK) return null
    return readJson(await fetch(`${API_URL}/api/matches/${id}`))
  },

  async deleteMatch(id) {
    if (USE_MOCK) return
    await readJson(await fetch(`${API_URL}/api/matches/${id}`, { method: 'DELETE' }))
  },

  async getCalibrationFrame(video) {
    if (USE_MOCK) return null
    const data = await readJson(await fetch(`${API_URL}/api/frame?video=${encodeURIComponent(video)}`))
    if (data.status === 'error') throw new Error(data.message || 'Could not extract a calibration frame')
    return data
  },

  async reanalyzeMatch(id, corners) {
    if (USE_MOCK) return null
    return readJson(await fetch(`${API_URL}/api/matches/${id}/reanalyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ corners }),
    }))
  },

  uploadUrl(filename) {
    return `${API_URL}/uploads/${encodeURIComponent(filename)}`
  },
}
