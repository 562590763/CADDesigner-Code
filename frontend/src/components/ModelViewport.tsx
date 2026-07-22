import { useEffect, useMemo, useState } from 'react'
import type { BufferGeometry } from 'three'
import { Canvas } from '@react-three/fiber'
import { Bounds, OrbitControls } from '@react-three/drei'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

interface ModelViewportProps {
  modelUrl?: string
  modelPath?: string
  localFileInputId?: string
  onModelReady?: (modelPath: string) => void
}

function ModelMesh({ geometry }: { geometry: BufferGeometry }) {
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color="#73cab9" metalness={0.16} roughness={0.44} />
    </mesh>
  )
}

function renderEmptyViewportState(
  title: string,
  body: string,
  localFileInputId?: string,
) {
  if (!localFileInputId) {
    return (
      <div className="empty-state viewport-empty-state">
        <h3>{title}</h3>
        <p>{body}</p>
      </div>
    )
  }

  return (
    <label
      htmlFor={localFileInputId}
      className="empty-state viewport-empty-state is-clickable"
    >
      <h3>{title}</h3>
      <p>{body}</p>
    </label>
  )
}

export function ModelViewport({
  modelUrl,
  modelPath,
  localFileInputId,
  onModelReady,
}: ModelViewportProps) {
  const [geometry, setGeometry] = useState<BufferGeometry | null>(null)
  const [loading, setLoading] = useState(
    Boolean(modelUrl && modelPath && modelPath.toLowerCase().endsWith('.stl')),
  )
  const [error, setError] = useState<string | null>(null)

  const isSupported = useMemo(
    () => Boolean(modelPath && modelPath.toLowerCase().endsWith('.stl')),
    [modelPath],
  )

  useEffect(() => {
    let cancelled = false
    let nextGeometry: BufferGeometry | null = null

    if (!modelUrl || !modelPath) {
      return undefined
    }

    if (!isSupported) {
      return undefined
    }

    const loader = new STLLoader()
    setLoading(true)
    setError(null)

    loader.load(
      modelUrl,
      (loadedGeometry) => {
        if (cancelled) {
          loadedGeometry.dispose()
          return
        }

        loadedGeometry.computeVertexNormals()
        loadedGeometry.center()
        nextGeometry = loadedGeometry
        setGeometry(loadedGeometry)
        setLoading(false)
        onModelReady?.(modelPath)
      },
      undefined,
      (loadError) => {
        if (cancelled) {
          return
        }
        setError(loadError instanceof Error ? loadError.message : 'Failed to load STL')
        setLoading(false)
      },
    )

    return () => {
      cancelled = true
      nextGeometry?.dispose()
    }
  }, [isSupported, modelPath, modelUrl, onModelReady])

  if (!modelUrl || !modelPath) {
    return renderEmptyViewportState(
      '3D preview will appear here',
      'Run a modeling turn and the newest generated STL will load into this viewport. Click to open a local STL now.',
      localFileInputId,
    )
  }

  if (!isSupported) {
    return renderEmptyViewportState(
      'Preview unavailable',
      'Only STL preview is enabled right now. Click to choose a local STL file.',
      localFileInputId,
    )
  }

  if (loading) {
    return (
      <div className="empty-state viewport-empty-state">
        <h3>Loading model</h3>
        <p>Fetching `{modelPath.split('/').pop()}` for interactive preview.</p>
      </div>
    )
  }

  if (error || !geometry) {
    return renderEmptyViewportState(
      'Preview unavailable',
      error ?? 'The geometry could not be prepared. Click to choose another local STL file.',
      localFileInputId,
    )
  }

  return (
    <div className="model-canvas-shell">
      <Canvas camera={{ position: [170, 120, 170], fov: 28 }}>
        <color attach="background" args={['#0d141b']} />
        <ambientLight intensity={0.82} />
        <directionalLight position={[8, 10, 6]} intensity={1.3} />
        <directionalLight position={[-8, -8, -6]} intensity={0.32} />
        <gridHelper args={[240, 16, '#294553', '#17242d']} position={[0, -36, 0]} />
        <Bounds fit clip observe margin={1.25}>
          <ModelMesh geometry={geometry} />
        </Bounds>
        <OrbitControls makeDefault enableDamping />
      </Canvas>
    </div>
  )
}
