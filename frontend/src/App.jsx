import { Component, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import {
  BarChart,
  Bar,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import mockResult from './mock/mock.json'
import { api } from './api'
import snookerImage from './assets/snooker-table.jpg'

const AnalysisContext = createContext(null)

const navItems = [
  ['/', 'New Analysis'],
  ['/calibration', 'Calibration'],
  ['/analysis', 'Match Analysis'],
  ['/timeline', 'Shot Timeline'],
  ['/stats', 'Player Stats'],
  ['/history', 'History'],
  ['/report', 'Report'],
]

function App() {
  const [result, setResult] = useState(null)
  const [history, setHistory] = useState([])
  const [uploadedVideo, setUploadedVideo] = useState(null)
  const [sourceVideo, setSourceVideo] = useState(null)
  const [activeMatchId, setActiveMatchId] = useState(null)
  const [calibrationCorners, setCalibrationCorners] = useState([])
  const value = useMemo(
    () => ({
      result, setResult, history, setHistory, uploadedVideo, setUploadedVideo,
      sourceVideo, setSourceVideo, activeMatchId, setActiveMatchId,
      calibrationCorners, setCalibrationCorners,
    }),
    [result, history, uploadedVideo, sourceVideo, activeMatchId, calibrationCorners],
  )

  return (
    <AnalysisContext.Provider value={value}>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">S</div>
            <div>
              <strong>Snooker Analyst</strong>
              <span>Computer vision</span>
            </div>
          </div>
          <nav>
            {navItems.map(([path, label]) => (
              <NavLink key={path} to={path} end={path === '/'}>
                {label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main>
          <PageErrorBoundary>
            <Routes>
              <Route path="/" element={<NewAnalysis />} />
              <Route path="/calibration" element={<Calibration />} />
              <Route path="/analysis" element={<MatchAnalysis />} />
              <Route path="/timeline" element={<ShotTimeline />} />
              <Route path="/stats" element={<PlayerStats />} />
              <Route path="/history" element={<History />} />
              <Route path="/report" element={<Report />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </PageErrorBoundary>
        </main>
      </div>
    </AnalysisContext.Provider>
  )
}

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <PageHeader eyebrow="Page error" title="This view could not be displayed" />
          <section className="card error-panel">
            <p>{this.state.error.message}</p>
            <button className="secondary" onClick={() => window.location.reload()}>Reload application</button>
          </section>
        </div>
      )
    }
    return this.props.children
  }
}

function useAnalysis() {
  return useContext(AnalysisContext)
}

function validateCalibrationCorners(corners, imageSize) {
  if (corners.length !== 4 || !imageSize?.width || !imageSize?.height) return ''

  const turns = corners.map((point, index) => {
    const next = corners[(index + 1) % corners.length]
    const afterNext = corners[(index + 2) % corners.length]
    return (next[0] - point[0]) * (afterNext[1] - next[1]) -
      (next[1] - point[1]) * (afterNext[0] - next[0])
  })
  const area = Math.abs(corners.reduce((sum, point, index) => {
    const next = corners[(index + 1) % corners.length]
    return sum + point[0] * next[1] - next[0] * point[1]
  }, 0)) / 2

  if (!turns.every((turn) => turn > 0) || area < imageSize.width * imageSize.height * 0.05) {
    return 'These points do not outline the table in top-left, top-right, bottom-right, bottom-left order. Clear markers and select the four cushion corners.'
  }
  return ''
}

function PageHeader({ eyebrow, title, description }) {
  return (
    <header className="page-header">
      <p>{eyebrow}</p>
      <h1>{title}</h1>
      {description && <span>{description}</span>}
    </header>
  )
}

function NewAnalysis() {
  const navigate = useNavigate()
  const {
    setResult, setHistory, setUploadedVideo, setSourceVideo, setActiveMatchId,
    calibrationCorners, setCalibrationCorners,
  } = useAnalysis()
  const [file, setFile] = useState(null)
  const [p1, setP1] = useState('Player 1')
  const [p2, setP2] = useState('Player 2')
  const [camera, setCamera] = useState('top')
  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const selectFile = (selectedFile) => {
    setFile(selectedFile)
    setCalibrationCorners([])
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!file) return
    setBusy(true)
    setProgress(0)
    setPhase('uploading')
    setErrorMessage('')
    try {
      if (api.useMock) {
        setPhase('processing')
        await new Promise((resolve) => setTimeout(resolve, 500))
        setProgress(100)
        setResult({
          ...mockResult,
          players: {
            p1: { name: p1, score: mockResult.players.p1.score },
            p2: { name: p2, score: mockResult.players.p2.score },
          },
        })
      } else {
        const formData = new FormData()
        formData.append('video', file)
        formData.append('title', file.name)
        formData.append('p1_name', p1)
        formData.append('p2_name', p2)
        if (calibrationCorners.length === 4) {
          formData.append('corners', JSON.stringify(calibrationCorners))
        }
        const response = await api.analyzeVideo(formData, (nextPhase, nextProgress) => {
          setPhase(nextPhase)
          if (nextProgress !== undefined) setProgress(nextProgress)
        })
        setResult(response.analysis)
        setUploadedVideo(response.annotated_video || response.video)
        setSourceVideo(response.video)
        setActiveMatchId(response.match_id)
        setCalibrationCorners(response.analysis.calibration?.corners || [])
        setHistory((items) => [{
          id: response.match_id,
          date: new Date().toISOString().slice(0, 10),
          title: file.name,
          p1_name: p1,
          p2_name: p2,
          p1_score: response.analysis.players?.p1?.score ?? null,
          p2_score: response.analysis.players?.p2?.score ?? null,
        }, ...items])
      }
      if (api.useMock) {
        setHistory((items) => [
          {
            id: Date.now(),
            date: new Date().toISOString().slice(0, 10),
            title: file.name,
            p1_name: p1,
            p2_name: p2,
            p1_score: mockResult.players.p1.score,
            p2_score: mockResult.players.p2.score,
          },
          ...items,
        ])
      }
      navigate('/analysis')
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setBusy(false)
      setPhase('')
    }
  }

  return (
    <div className="page">
      <PageHeader eyebrow="New match" title="Upload match video" description="Configure players and camera view before analysis." />
      <div className="grid-two">
        <section
          className="card dropzone"
          style={{ '--snooker-image': `url(${snookerImage})` }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            selectFile(event.dataTransfer.files[0] || null)
          }}
        >
          <input id="video-file" type="file" accept=".mp4,.mov,.avi,.webm" onChange={(event) => selectFile(event.target.files[0] || null)} />
          <label htmlFor="video-file">
            <span className="upload-icon">+</span>
            <strong>{file ? file.name : 'Drop a match video here'}</strong>
            <small>MP4, MOV, AVI or WEBM</small>
          </label>
        </section>
        <form className="card form-card" onSubmit={submit}>
          <label>Player 1
            <input value={p1} onChange={(event) => setP1(event.target.value)} />
          </label>
          <label>Player 2
            <input value={p2} onChange={(event) => setP2(event.target.value)} />
          </label>
          <fieldset>
            <legend>Camera angle</legend>
            <div className="segmented">
              {['top', 'side'].map((type) => (
                <button type="button" className={camera === type ? 'active' : ''} onClick={() => setCamera(type)} key={type}>
                  {type === 'top' ? 'Top view' : 'Side view'}
                </button>
              ))}
            </div>
          </fieldset>
          {busy && (
            <div className="upload-progress">
              <p role="status" aria-live="polite">
                {phase === 'uploading'
                  ? `Uploading video… ${progress}%`
                  : 'Upload complete. Processing video frames; longer videos take more time.'}
              </p>
              <div className={`progress ${phase === 'processing' ? 'is-indeterminate' : ''}`}>
                <span style={{ width: phase === 'uploading' ? `${progress}%` : undefined }} />
              </div>
            </div>
          )}
          {errorMessage && <p className="upload-error" role="alert">{errorMessage}</p>}
          <button className="primary" type="submit" disabled={!file || busy}>
            {busy ? (phase === 'uploading' ? 'Uploading…' : 'Processing…') : 'Analyze match'}
          </button>
        </form>
      </div>
    </div>
  )
}

function Calibration() {
  const {
    sourceVideo, activeMatchId, calibrationCorners, setCalibrationCorners,
    setResult, setHistory, setUploadedVideo, setSourceVideo,
  } = useAnalysis()
  const navigate = useNavigate()
  const imageRef = useRef(null)
  const [frame, setFrame] = useState(null)
  const [imageSize, setImageSize] = useState(null)
  const [markers, setMarkers] = useState(calibrationCorners)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [markersDirty, setMarkersDirty] = useState(false)
  const cornerValidationError = validateCalibrationCorners(markers, imageSize)

  useEffect(() => {
    let active = true
    setFrame(null)
    setImageSize(null)
    setError('')
    if (!sourceVideo) return () => { active = false }

    setLoading(true)
    api.getCalibrationFrame(sourceVideo)
      .then((data) => {
        if (!data.frame) throw new Error('The server did not return a calibration frame')
        if (active) setFrame(data.frame)
      })
      .catch((requestError) => {
        if (active) setError(requestError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [sourceVideo])

  const addMarker = (event) => {
    if (markers.length >= 4 || !imageRef.current?.naturalWidth) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    setMarkers((current) => [
      ...current,
      [x * imageRef.current.naturalWidth, y * imageRef.current.naturalHeight],
    ])
    setMarkersDirty(true)
  }

  const saveCalibration = async () => {
    if (markers.length !== 4 || !activeMatchId) return
    setSaving(true)
    setError('')
    try {
      const response = await api.reanalyzeMatch(activeMatchId, markers)
      setCalibrationCorners(markers)
      setMarkersDirty(false)
      setResult(response.analysis)
      setSourceVideo(response.video)
      setUploadedVideo(response.annotated_video || response.video)
      setHistory((items) => items.map((match) => (
        String(match.id) === String(response.match_id)
          ? {
              ...match,
              p1_score: response.analysis.players?.p1?.score ?? null,
              p2_score: response.analysis.players?.p2?.score ?? null,
            }
          : match
      )))
      navigate('/analysis')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <PageHeader eyebrow="Calibration" title="Calibrate the table" description="Mark the table's four corners to correct perspective and re-run this match." />
      <div className="calibration-layout">
        <section className="card calibration-frame-card">
          {loading && <EmptyState text="Loading a frame from the uploaded video..." />}
          {!loading && !sourceVideo && (
            <div className="calibration-empty">
              <EmptyState text="Choose a saved match to load its frame and enable calibration." />
              <button className="secondary" type="button" onClick={() => navigate('/history')}>Choose match from History</button>
            </div>
          )}
          {!loading && sourceVideo && error && <p className="upload-error" role="alert">{error}</p>}
          {!loading && frame && (
            <div className="calibration-image" onClick={addMarker}>
                <img
                  ref={imageRef}
                  src={frame}
                  alt="Video frame for table corner calibration"
                  onLoad={(event) => setImageSize({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  })}
                />
              {markers.length > 1 && imageSize && (
                <svg className="calibration-outline" viewBox={`0 0 ${imageSize.width} ${imageSize.height}`} aria-hidden="true">
                  <polyline
                    points={markers.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke={cornerValidationError ? '#f0a39a' : '#e0be55'}
                    strokeWidth={Math.max(imageSize.width, imageSize.height) / 300}
                    strokeDasharray={markers.length === 4 ? 'none' : `${imageSize.width / 60} ${imageSize.width / 90}`}
                  />
                </svg>
              )}
              {markers.map(([x, y], index) => (
                <span
                  className="corner-marker"
                  style={{
                      left: `${imageSize ? (x / imageSize.width) * 100 : 0}%`,
                      top: `${imageSize ? (y / imageSize.height) * 100 : 0}%`,
                  }}
                  key={index}
                >
                  {index + 1}
                </span>
              ))}
            </div>
          )}
        </section>
        <aside className="card calibration-panel">
          <p className="calibration-match">
            {sourceVideo ? `Selected video: ${sourceVideo}` : 'No match selected'}
          </p>
          <h3>{markers.length} of 4 corners</h3>
          <p>Click each table cushion corner in order:</p>
          <ol>
            {['Top left', 'Top right', 'Bottom right', 'Bottom left'].map((label, index) => (
              <li className={markers[index] ? 'done' : ''} key={label}>{index + 1}. {label}</li>
            ))}
          </ol>
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setMarkers([])
              setCalibrationCorners([])
              setMarkersDirty(true)
            }}
            disabled={!markers.length || saving}
          >
            Clear markers
          </button>
          <button
            className="primary"
            type="button"
            disabled={markers.length !== 4 || !activeMatchId || !frame || saving || loading || Boolean(cornerValidationError)}
            onClick={saveCalibration}
          >
            {saving ? 'Re-analyzing match…' : 'Apply corners & re-analyze'}
          </button>
          {cornerValidationError && <p className="upload-error" role="alert">{cornerValidationError}</p>}
          {saving && <p className="calibration-progress" role="status">Applying perspective correction and updating this saved match. Keep this page open.</p>}
          {!saving && markersDirty && markers.length === 4 && (
            <p className="calibration-progress" role="status">Four corners selected. Apply them to update the saved analysis.</p>
          )}
          {error && !loading && <p className="upload-error" role="alert">{error}</p>}
        </aside>
      </div>
    </div>
  )
}

function MatchAnalysis() {
  const { result, uploadedVideo } = useAnalysis()
  const navigate = useNavigate()
  const [currentTime, setCurrentTime] = useState(0)
  if (!result) {
    return (
      <div className="page">
        <PageHeader eyebrow="Live analysis" title="Match analysis" description="Upload a video to begin real detection." />
        <EmptyState text="No analysis has been produced yet" />
      </div>
    )
  }
  const ballPositions = Array.isArray(result.ball_positions) ? result.ball_positions : []
  const nearest = ballPositions.reduce((best, sample) =>
    !best || Math.abs(sample.t - currentTime) < Math.abs(best.t - currentTime) ? sample : best
  , null)

  const shots = Array.isArray(result.shots) ? result.shots : []
  const visibleShots = shots.filter((shot) => shot.time <= currentTime)
  const p1Score = visibleShots.filter((shot) => shot.player === 'p1').reduce((sum, shot) => sum + shot.points, 0)
  const p2Score = visibleShots.filter((shot) => shot.player === 'p2').reduce((sum, shot) => sum + shot.points, 0)
  const samplesWithBallDetections = ballPositions.filter(
    (sample) => Array.isArray(sample.balls) && sample.balls.length > 0,
  ).length
  const maxBallsInSample = ballPositions.reduce(
    (max, sample) => Math.max(max, Array.isArray(sample.balls) ? sample.balls.length : 0),
    0,
  )
  const fullTablePercent = Math.round((result.video?.good_frame_ratio ?? 0) * 100)

  return (
    <div className="page">
      <PageHeader eyebrow="Live analysis" title="Match analysis" description="Final match scores, detected shots, and ball positions." />
      {result.calibration?.used && (
        <div className="calibration-applied" role="status">
          <span>Perspective correction applied to this analysis.</span>
          <button className="secondary" type="button" onClick={() => navigate('/calibration')}>Adjust corners</button>
        </div>
      )}
      <div className="analysis-grid">
        <section className="card video-card">
          {uploadedVideo ? (
            <video
              className="detected-video"
              controls
              src={api.uploadUrl(uploadedVideo)}
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            />
          ) : (
            <div className="video-placeholder">
              <span>Video preview not available</span>
              <small>{currentTime.toFixed(1)} / {(result.video?.duration ?? 0).toFixed(1)} seconds</small>
            </div>
          )}
          <input
            className="timeline-range"
            type="range"
            min="0"
            max={result.video?.duration || 0}
            step="0.1"
            value={currentTime}
            onChange={(event) => setCurrentTime(Number(event.target.value))}
          />
        </section>
        <section className="card scoreboard">
          <h3>Final score</h3>
          <div className="score-row">
            <span>{result.players?.p1?.name || 'Player 1'}</span><strong>{result.players?.p1?.score ?? p1Score}</strong>
          </div>
          <div className="score-row">
            <span>{result.players?.p2?.name || 'Player 2'}</span><strong>{result.players?.p2?.score ?? p2Score}</strong>
          </div>
          <div className="score-meta">
            <span>Score at {currentTime.toFixed(1)}s</span><strong>{p1Score} - {p2Score}</strong>
          </div>
          <div className="score-meta">
            <span>Scoring shots detected</span><strong>{shots.length}</strong>
          </div>
          <div className="score-meta">
            <span>Fouls detected</span><strong>{result.summary?.fouls ?? 0}</strong>
          </div>
          <div className="score-meta">
            <span>Ball-positive samples</span><strong>{samplesWithBallDetections} / {ballPositions.length}</strong>
          </div>
          <div className="score-meta">
            <span>Most balls in one sample</span><strong>{maxBallsInSample}</strong>
          </div>
          <div className="score-meta">
            <span>Full-table view</span><strong>{fullTablePercent}%</strong>
          </div>
          {!shots.length && (
            <p className="analysis-note">
              No scoring shots were recognized, so the estimated score is 0–0. Ball tracking found
              {' '}{samplesWithBallDetections} of {ballPositions.length} usable samples. Player names are labels;
              this version tracks balls, not people.
            </p>
          )}
        </section>
        <section className="card minimap-card">
          <h3>Top-down positions</h3>
          {nearest ? <Minimap balls={nearest.balls || []} /> : <EmptyState text="No ball positions detected in this video" />}
        </section>
      </div>
    </div>
  )
}

function Minimap({ balls }) {
  return (
    <div className="minimap">
      {balls.map((ball, index) => (
        <span
          className={`ball ball-${ball.color}`}
          style={{ left: `${ball.x * 100}%`, top: `${ball.y * 100}%` }}
          title={ball.color}
          key={`${ball.color}-${index}`}
        />
      ))}
    </div>
  )
}

function ShotTimeline() {
  const { result } = useAnalysis()
  const navigate = useNavigate()
  if (!result) {
    return <div className="page"><PageHeader eyebrow="Events" title="Shot timeline" /><EmptyState text="Analyze a video to see detected shots" /></div>
  }
  const shots = Array.isArray(result.shots) ? result.shots : []

  return (
    <div className="page">
      <PageHeader eyebrow="Events" title="Shot timeline" description="Detected shots in chronological order." />
      <div className="card table-card">
        <table>
          <thead>
            <tr><th>Time</th><th>Player</th><th>Potted</th><th>Points</th><th>Foul</th><th>Confidence</th></tr>
          </thead>
          <tbody>
            {shots.map((shot) => (
              <tr className={shot.confidence === 'low' ? 'low-confidence' : ''} onClick={() => navigate('/analysis')} key={shot.id}>
                <td>{shot.time.toFixed(1)}s</td>
                <td>{result.players?.[shot.player]?.name || shot.player}</td>
                <td><span className={`colour-dot ${shot.potted}`}>{shot.potted}</span></td>
                <td>{shot.points}</td>
                <td>{shot.foul ? 'Yes' : 'No'}</td>
                <td><span className={`badge ${shot.confidence}`}>{shot.confidence}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shots.length && <EmptyState text="No shots detected in this video" />}
      </div>
    </div>
  )
}

function PlayerStats() {
  const { result } = useAnalysis()
  if (!result) {
    return <div className="page"><PageHeader eyebrow="Performance" title="Player statistics" /><EmptyState text="Analyze a video to see computed statistics" /></div>
  }
  const shots = Array.isArray(result.shots) ? result.shots : []
  let runningP1 = 0
  let runningP2 = 0
  const progression = shots.map((shot) => {
    if (shot.player === 'p1') runningP1 += shot.points
    if (shot.player === 'p2') runningP2 += shot.points
    return { time: shot.time, p1: runningP1, p2: runningP2 }
  })
  const pots = shots.filter((shot) => shot.potted && shot.potted !== 'none' && shot.potted !== 'unknown').reduce((counts, shot) => {
    counts[shot.potted] = (counts[shot.potted] || 0) + 1
    return counts
  }, {})
  const potData = Object.entries(pots).map(([color, count]) => ({ color, count }))

  return (
    <div className="page">
      <PageHeader eyebrow="Performance" title="Player statistics" description="Charts are derived only from detected shot records." />
      <div className="stats-grid">
        <section className="card chart-card">
          <h3>Score progression</h3>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={progression}>
              <CartesianGrid stroke="#24352f" strokeDasharray="3 3" />
              <XAxis dataKey="time" stroke="#91a49c" />
              <YAxis stroke="#91a49c" />
              <Tooltip />
              <Line type="monotone" dataKey="p1" name={result.players?.p1?.name || 'Player 1'} stroke="#efc94c" />
              <Line type="monotone" dataKey="p2" name={result.players?.p2?.name || 'Player 2'} stroke="#55a7c9" />
            </LineChart>
          </ResponsiveContainer>
        </section>
        <section className="card chart-card">
          <h3>Pots by colour</h3>
          {potData.length ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={potData}>
                <CartesianGrid stroke="#24352f" strokeDasharray="3 3" />
                <XAxis dataKey="color" stroke="#91a49c" />
                <YAxis allowDecimals={false} stroke="#91a49c" />
                <Tooltip />
                <Bar dataKey="count" fill="#2fbf71" />
              </BarChart>
            </ResponsiveContainer>
          ) : <EmptyState text="No potted balls detected" />}
        </section>
      </div>
    </div>
  )
}

function History() {
  const {
    history, setHistory, setResult, setUploadedVideo, setSourceVideo,
    setActiveMatchId, setCalibrationCorners,
  } = useAnalysis()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  const openMatch = async (matchId, destination) => {
    try {
      const saved = await api.getMatch(matchId)
      setResult(saved.result_json)
      setUploadedVideo(saved.result_json?.annotated_video || saved.video_filename)
      setSourceVideo(saved.video_filename)
      setActiveMatchId(saved.id)
      setCalibrationCorners(saved.result_json?.calibration?.corners || [])
      navigate(destination)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  useEffect(() => {
    if (api.useMock) return
    setLoading(true)
    api.getMatches()
      .then(setHistory)
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false))
  }, [setHistory])

  if (loading) return <div className="page"><PageHeader eyebrow="Saved matches" title="Match history" /><EmptyState text="Loading matches..." /></div>
  if (error) return <div className="page"><PageHeader eyebrow="Saved matches" title="Match history" /><EmptyState text={error} /></div>
  return (
    <div className="page">
      <PageHeader eyebrow="Saved matches" title="Match history" description="Previously analyzed matches." />
      {history.length ? (
        <div className="card table-card">
          <table>
            <thead><tr><th>Date</th><th>Match</th><th>Players</th><th>Score</th><th></th></tr></thead>
            <tbody>
              {history.map((match) => (
                <tr
                  key={match.id}
                  onClick={() => openMatch(match.id, '/analysis')}
                >
                  <td>{match.date}</td>
                  <td>{match.title}</td>
                  <td>{match.p1_name} vs {match.p2_name}</td>
                  <td>{match.p1_score} - {match.p2_score}</td>
                  <td>
                    <button
                      className="secondary"
                      onClick={(event) => {
                        event.stopPropagation()
                        openMatch(match.id, '/calibration')
                      }}
                    >
                      Calibrate
                    </button>
                    <button
                      className="danger"
                      onClick={async (event) => {
                        event.stopPropagation()
                        if (!api.useMock) {
                          try {
                            await api.deleteMatch(match.id)
                          } catch (requestError) {
                            setError(requestError.message)
                            return
                          }
                        }
                        setHistory((items) => items.filter((item) => item.id !== match.id))
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState text="No saved matches" />}
    </div>
  )
}

function Report() {
  const { result } = useAnalysis()
  const [evaluation, setEvaluation] = useState(null)
  const [evaluationLoading, setEvaluationLoading] = useState(true)
  const [evaluationError, setEvaluationError] = useState('')

  useEffect(() => {
    let active = true
    api.getEvaluation()
      .then((data) => {
        if (active) setEvaluation(data)
      })
      .catch((requestError) => {
        if (active) setEvaluationError(requestError.message)
      })
      .finally(() => {
        if (active) setEvaluationLoading(false)
      })
    return () => { active = false }
  }, [])

  const shots = Array.isArray(result?.shots) ? result.shots : []
  const ballSamples = Array.isArray(result?.ball_positions) ? result.ball_positions : []
  const pots = shots.filter((shot) => shot.potted && !['none', 'unknown'].includes(shot.potted) && !shot.foul).length
  const evaluatedRows = evaluation?.rows?.filter((row) => row.status === 'evaluated') || []

  return (
    <div className="page">
      <PageHeader eyebrow="Match report" title="Analysis report" description="A clear summary of this match, calibration, and what the detector can verify." />
      <div className="report-grid">
        <section className="card report-workflow">
          <div className="report-section-heading">
            <div><p className="report-eyebrow">Project workflow</p><h2>From video to match insights</h2></div>
            <span className="report-status">{result ? 'Analysis available' : 'Ready for a match'}</span>
          </div>
          <ol className="workflow-steps">
            <li className="workflow-step complete"><span>1</span><div><strong>Choose video</strong><small>Upload a supported match clip.</small></div></li>
            <li className={result?.calibration?.used ? 'workflow-step complete' : 'workflow-step'}><span>2</span><div><strong>Calibrate table</strong><small>{result?.calibration?.used ? 'Four corners applied.' : 'Optional: mark corners for perspective correction.'}</small></div></li>
            <li className={result ? 'workflow-step complete' : 'workflow-step'}><span>3</span><div><strong>Detect and track</strong><small>OpenCV samples ball positions and estimates shot events.</small></div></li>
            <li className={result ? 'workflow-step complete' : 'workflow-step'}><span>4</span><div><strong>Review results</strong><small>Inspect score, timeline, player stats, and this report.</small></div></li>
          </ol>
        </section>
        <section className="card report-summary">
          <div className="report-section-heading">
            <div><p className="report-eyebrow">Current match</p><h2>Detection summary</h2></div>
            {result && <span className={`report-status ${result.calibration?.used ? 'is-calibrated' : ''}`}>{result.calibration?.used ? 'Calibrated' : 'Uncalibrated'}</span>}
          </div>
          {result ? (
            <>
              <div className="report-metrics">
                <div><span>Score</span><strong>{result.players?.p1?.score ?? '-'} – {result.players?.p2?.score ?? '-'}</strong><small>{result.players?.p1?.name || 'Player 1'} vs {result.players?.p2?.name || 'Player 2'}</small></div>
                <div><span>Shot events</span><strong>{shots.length}</strong><small>{pots} detected pots · {result.summary?.fouls ?? 0} fouls</small></div>
                <div><span>Ball samples</span><strong>{ballSamples.length}</strong><small>{result.video?.analyzed_frames ?? 0} frames analyzed</small></div>
                <div><span>Table visibility</span><strong>{Math.round((result.video?.good_frame_ratio ?? 0) * 100)}%</strong><small>{result.video?.duration ?? 0}s video</small></div>
              </div>
              <p className="report-disclaimer">These are computer-vision estimates, not verified match statistics.</p>
            </>
          ) : (
            <div className="report-empty">
              <p>Select a saved match in History or upload a video to populate its analysis summary.</p>
              <NavLink className="secondary report-link" to="/history">Open match history</NavLink>
            </div>
          )}
        </section>
        <section className="card report-evaluation">
          <div className="report-section-heading"><div><p className="report-eyebrow">Accuracy check</p><h2>Ground-truth evaluation</h2></div></div>
          {evaluationLoading ? <EmptyState text="Checking evaluation data..." /> : evaluationError ? (
            <p className="upload-error" role="alert">{evaluationError}</p>
          ) : evaluatedRows.length ? (
            <div className="table-card">
              <table>
                <thead><tr><th>Clip</th><th>Real pots</th><th>Detected</th><th>Precision</th><th>Recall</th><th>Score error</th></tr></thead>
                <tbody>{evaluatedRows.map((row) => (
                  <tr key={row.clip}>
                    <td>{row.clip}</td><td>{row.real_pots ?? '-'}</td><td>{row.detected_pots ?? '-'}</td>
                    <td>{row.precision ?? '-'}</td><td>{row.recall ?? '-'}</td><td>{row.score_error ?? '-'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : (
            <div className="evaluation-empty">
              <span className="report-status is-pending">Not measured</span>
              <p>Accuracy metrics are intentionally not estimated. The project needs manually verified pots, fouls, and final scores for a video before precision or recall can be calculated.</p>
              <code>python evaluation\run_eval.py</code>
              <small>Add labeled match data to <code>evaluation\ground_truth.json</code> before running this command.</small>
            </div>
          )}
        </section>
        <section className="card report-limitations">
          <div className="report-section-heading"><div><p className="report-eyebrow">Reliability</p><h2>Known limitations</h2></div></div>
          {result?.limitations?.length ? (
            <ul className="limitations">{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
          ) : !result ? (
            <ul className="limitations">
              <li>Ball colours and positions can be affected by lighting, occlusion, and camera angle.</li>
              <li>Shot and score estimates require review; they are not a rules-certified score.</li>
              <li>Perspective correction requires accurate corner clicks on the table cushions.</li>
            </ul>
          ) : (
            <ul className="limitations">
              <li>Ball tracking uses colour thresholds and may miss occluded or visually similar balls.</li>
              <li>Shot and score events are estimates and should be checked against the video.</li>
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function EmptyState({ text }) {
  return <div className="empty-state"><span>No data</span><p>{text}</p></div>
}

export default App
