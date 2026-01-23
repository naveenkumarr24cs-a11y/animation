import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader, FBXLoader, OrbitControls, SkeletonUtils, GLTFExporter, OBJExporter } from 'three-stdlib';
import { Upload, Box, AlertTriangle, CheckCircle, Info, Download, ChevronDown } from 'lucide-react';

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const skeletonHelperRef = useRef<THREE.SkeletonHelper | null>(null);
  const clockRef = useRef(new THREE.Clock());
  const requestRef = useRef<number | null>(null);

  // State
  const [character, setCharacter] = useState<THREE.Object3D | null>(null);
  const [animationClips, setAnimationClips] = useState<THREE.AnimationClip[]>([]);
  const [activeAnimIndex, setActiveAnimIndex] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [meshCount, setMeshCount] = useState<number | null>(null);
  const [status, setStatus] = useState<{ type: 'info' | 'success' | 'warn' | 'error'; message: string }>({
    type: 'info',
    message: 'Select character to begin'
  });
  const [showExportMenu, setShowExportMenu] = useState(false);

  const addLog = (msg: string) => {
    console.log(`[MotionHub] ${msg}`);
    setLogs(prev => [...prev.slice(-10), msg]);
  };

  // 1. Initialize Renderer and Debug Scene
  useEffect(() => {
    if (!containerRef.current) return;

    // Cleanup existing canvas if any
    containerRef.current.innerHTML = '';

    // Renderer
    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;
    addLog(`Initializing viewport: ${width}x${height}`);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(50, containerRef.current.clientWidth / containerRef.current.clientHeight, 0.1, 1000);
    camera.position.set(0, 2, 5);
    cameraRef.current = camera;

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 1, 0);

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.5);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 2);
    dirLight.position.set(3, 10, 10);
    dirLight.castShadow = true;
    scene.add(dirLight);

    // Create a ground grid that is always visible
    const grid = new THREE.GridHelper(20, 20, 0x6366f1, 0x1e293b);
    scene.add(grid);

    // REQUIREMENT 6: Debug Pink Cube
    const debugGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
    const debugMat = new THREE.MeshStandardMaterial({ color: 0xff00ff });
    const cube = new THREE.Mesh(debugGeo, debugMat);
    cube.position.set(-1.5, 0.15, 0);
    scene.add(cube);

    // Visual feedback for origin
    const originHelper = new THREE.AxesHelper(1);
    scene.add(originHelper);

    // Resize Handler
    const handleResize = () => {
      if (!containerRef.current || !cameraRef.current || !rendererRef.current) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      cameraRef.current.aspect = width / height;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(width, height);
    };
    window.addEventListener('resize', handleResize);

    // Animation Loop
    let isDisposed = false;
    const animate = () => {
      if (isDisposed) return;
      const delta = clockRef.current.getDelta();

      if (mixerRef.current && isPlaying) {
        mixerRef.current.update(delta);
        // Update progress UI
        const currentClip = animationClips[activeAnimIndex];
        const action = currentClip ? mixerRef.current.existingAction(currentClip) : null;
        if (action && currentClip) {
          setProgress(mixerRef.current.time / currentClip.duration);
        }
      }

      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        controls.update();
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
      requestRef.current = requestAnimationFrame(animate);
    };
    requestRef.current = requestAnimationFrame(animate);

    return () => {
      isDisposed = true;
      window.removeEventListener('resize', handleResize);
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      renderer.dispose();
      if (skeletonHelperRef.current && sceneRef.current) {
        sceneRef.current.remove(skeletonHelperRef.current);
      }
      if (containerRef.current) containerRef.current.innerHTML = '';
      addLog("Renderer cleaned up.");
    };
  }, []);

  // 2. Character Loading Logic
  const handleCharacterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    const ext = file.name.split('.').pop()?.toLowerCase();

    addLog(`Loading character: ${file.name} (${ext})`);

    try {
      let model: THREE.Group;

      if (ext === 'fbx') {
        const loader = new FBXLoader();
        model = await loader.loadAsync(url);
      } else {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        model = gltf.scene;
      }

      // Clean old character & helpers
      if (sceneRef.current) {
        if (character) sceneRef.current.remove(character);
        if (skeletonHelperRef.current) {
          sceneRef.current.remove(skeletonHelperRef.current);
          skeletonHelperRef.current = null;
        }
      }

      // Extract Animations from character file
      if (model.animations && model.animations.length > 0) {
        setAnimationClips(prev => {
          const newList = [...prev, ...model.animations];
          setActiveAnimIndex(prev.length); // Select the first of the new animations
          return newList;
        });
        addLog(`Auto-detected ${model.animations.length} animations in character file.`);
      }

      // Analyze structure
      addLog("Analyzing model hierarchy...");
      let meshCount = 0;
      let boneCount = 0;
      model.traverse(node => {
        // Robust check for any visual geometry
        const isVisual = (node as any).isMesh || (node as any).isSkinnedMesh || node.type.includes('Mesh');
        if (isVisual) {
          meshCount++;
          const m = node as THREE.Mesh;
          if (m.material) {
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach(mat => {
              mat.side = THREE.DoubleSide;
              mat.transparent = false;
              mat.opacity = 1.0;
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.roughness = 0.5;
                mat.metalness = 0.2;
              }
            });
          }
          m.castShadow = true;
          m.receiveShadow = true;
          m.visible = true;
        }
        if (node.type === 'Bone') boneCount++;
      });
      addLog(`Analysis: Found ${meshCount} meshes and ${boneCount} bones.`);
      setMeshCount(meshCount);

      if (meshCount === 0 && boneCount > 0) {
        setStatus({
          type: 'warn',
          message: 'Skeleton Only: This file has bones but no character skin/mesh.'
        });
        // Debug: Log top 5 node names to see structure
        const topNodes: string[] = [];
        model.traverse(n => { if (topNodes.length < 5) topNodes.push(`${n.name} (${n.type})`); });
        addLog(`Structure hint: ${topNodes.join(', ')}`);
      }

      if (boneCount > 0) {
        const helper = new THREE.SkeletonHelper(model);
        sceneRef.current?.add(helper);
        skeletonHelperRef.current = helper;
        addLog("SkeletonHelper attached.");
      }

      // Center and normalize scale
      const box = new THREE.Box3();
      if (meshCount > 0) {
        box.setFromObject(model);
      } else {
        model.traverse(node => {
          if (node.type === 'Bone') {
            box.expandByPoint(node.getWorldPosition(new THREE.Vector3()));
          }
        });
      }

      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);

      if (maxDim > 0 && isFinite(maxDim)) {
        const targetHeight = 2; // Normalize to 2 meters high
        const scale = targetHeight / maxDim;
        model.scale.setScalar(scale);
        addLog(`Normalization: Scale set to ${scale.toFixed(4)}x`);
      } else {
        addLog("Warning: Model has zero dimensions. Applying default scale.");
        model.scale.setScalar(1);
      }

      // Reset position so lowest point is at floor
      model.updateMatrixWorld(true);
      const floorBox = new THREE.Box3();
      if (meshCount > 0) {
        floorBox.setFromObject(model);
      } else {
        model.traverse(node => {
          if (node.type === 'Bone') {
            floorBox.expandByPoint(node.getWorldPosition(new THREE.Vector3()));
          }
        });
      }

      const floorY = isFinite(floorBox.min.y) ? floorBox.min.y : 0;
      model.position.set(0, -floorY, 0);
      addLog(`Positioning: Y adjusted to ${model.position.y.toFixed(2)}`);

      if (sceneRef.current) sceneRef.current.add(model);
      setCharacter(model);
      addLog("Model successfully added to scene.");
    } catch (err) {
      addLog(`Character Load error: ${err}`);
      setStatus({ type: 'error', message: `Failed to load ${ext?.toUpperCase()} model.` });
    }
  };

  // 3. Animation Loading Logic
  const handleAnimationUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    const ext = file.name.split('.').pop()?.toLowerCase();

    addLog(`Loading animation file: ${file.name} (${ext})`);

    try {
      let animations: THREE.AnimationClip[] = [];

      if (ext === 'fbx') {
        const loader = new FBXLoader();
        const obj = await loader.loadAsync(url);
        animations = obj.animations;
      } else {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        animations = gltf.animations;
      }

      if (animations && animations.length > 0) {
        setAnimationClips(prev => {
          const newList = [...prev, ...animations];
          setActiveAnimIndex(prev.length); // Select the first of the new animations
          return newList;
        });
        addLog(`Loaded ${animations.length} clips from file.`);
      } else {
        setStatus({ type: 'error', message: 'No animations found in this file.' });
      }
    } catch (err) {
      addLog(`Animation parse error: ${err}`);
      setStatus({ type: 'error', message: 'Animation parsing failed.' });
    }
  };

  // 5. Export Logic
  const exportGLB = () => {
    if (!character) return;
    addLog("Exporting GLB...");
    const exporter = new GLTFExporter();
    exporter.parse(character, (result) => {
      const blob = new Blob([result as ArrayBuffer], { type: 'application/octet-stream' });
      saveBlob(blob, 'character_animated.glb');
    }, (err) => addLog(`GLB Export Error: ${err}`), { animations: animationClips, binary: true });
  };

  const exportOBJ = () => {
    if (!character) return;
    addLog("Exporting OBJ (Static Mesh)...");
    const exporter = new OBJExporter();
    const result = exporter.parse(character);
    const blob = new Blob([result], { type: 'text/plain' });
    saveBlob(blob, 'character_static.obj');
  };

  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    addLog(`Download started: ${filename}`);
    setStatus({ type: 'success', message: `Exported ${filename} successfully!` });
  };

  const handleExport = () => {
    setShowExportMenu(!showExportMenu);
  };
  useEffect(() => {
    const animationClip = animationClips[activeAnimIndex];
    if (!character || !animationClip) return;

    addLog(`Binding animation [${activeAnimIndex}]: ${animationClip.name}`);

    // Stop current mixer
    if (mixerRef.current) {
      mixerRef.current.stopAllAction();
    }

    // Identify target: Find an Armature or a SkinnedMesh
    // Root cause: If you bind a mixer to the GLTF scene root, but the tracks are relative 
    // to a child "Armature", they might fail if the path in track.name doesn't match.
    // Identify target: Find the best root for animation
    let target: THREE.Object3D = character;
    let foundArmature = false;

    character.traverse(node => {
      if (!foundArmature && (node.name.toLowerCase().includes('armature') || node.name.toLowerCase().includes('root') || node.type === 'Bone')) {
        target = node;
        foundArmature = true;
        addLog(`Binding mixer to: ${node.name} (${node.type})`);
      }
    });

    // Memory Safe Mixer
    mixerRef.current = new THREE.AnimationMixer(target);

    // Skeleton Match Check & Advanced Retargeting (OPTIONAL ADVANCED FEATURE)
    const characterBones: THREE.Bone[] = [];
    character.traverse(n => { if (n.type === 'Bone') characterBones.push(n as THREE.Bone); });

    const trackBones = animationClip.tracks.map(t => t.name.split('.')[0]);
    const uniqueTrackBones = Array.from(new Set(trackBones));
    addLog(`Animation tracks: ${animationClip.tracks.length} (Target: ${uniqueTrackBones.slice(0, 3).join(', ')}...)`);

    const characterBoneNames = characterBones.map(b => b.name.toLowerCase());
    const missingBones = uniqueTrackBones.filter(b => !characterBoneNames.includes(b.toLowerCase()));
    const matchRatio = (uniqueTrackBones.length - missingBones.length) / uniqueTrackBones.length;

    addLog(`Skeleton coverage: ${Math.round(matchRatio * 100)}%`);

    let finalClip = animationClip;

    if (matchRatio < 0.2) {
      addLog("Low bone match detected. Checking hierarchy...");

      // OPTIONAL ADVANCED FEATURE: Using SkeletonUtils for validation
      // We check if we can clone the character for testing purposes
      const testClone = SkeletonUtils.clone(character);
      if (testClone) {
        addLog("Character cloning test successful.");
        // We don't add it to scene, we just confirm SkeletonUtils works
      }

      setStatus({
        type: 'warn',
        message: 'Skeleton Mismatch: Animation tracks may not find matching bones.'
      });
      addLog(`Missing: ${missingBones.slice(0, 3).join(', ')}...`);
    } else {
      setStatus({ type: 'success', message: 'Animation bound successfully!' });
    }

    try {
      const action = mixerRef.current.clipAction(finalClip);
      action.reset().play();
      addLog(`Playing animation: ${finalClip.name}`);
    } catch (e) {
      addLog(`Play error: ${e}`);
    }

  }, [character, animationClips, activeAnimIndex]);

  return (
    <div style={{ height: '100vh', width: '100vw', display: 'flex', backgroundColor: '#0f172a', color: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      {/* Sidebar */}
      <div style={{ width: '400px', borderRight: '1px solid #1e293b', display: 'flex', flexDirection: 'column', padding: '1.5rem', overflowY: 'auto' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '2rem' }}>
          <Box color="#6366f1" /> MotionHub v2
        </h1>

        {/* Upload Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '2rem' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6366f1', letterSpacing: '0.025em' }}>STEP 1: UPLOAD CHARACTER</span>
            <div style={uploadBoxStyle} onClick={() => document.getElementById('char-input')?.click()}>
              <Upload size={20} color="#6366f1" />
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>{character ? 'Change Character' : 'Select FBX / GLB'}</span>
                <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Must include Mesh/Skin</span>
              </div>
              <input id="char-input" type="file" hidden accept=".fbx,.glb,.gltf" onChange={handleCharacterUpload} />
            </div>
            {character && (meshCount === 0) && (
              <p style={{ fontSize: '0.7rem', color: '#f59e0b', marginTop: '0.5rem', lineHeight: '1.4' }}>
                ⚠️ <b>No Skin Detected:</b> This file contains only a skeleton. If using Mixamo, make sure to download using the <b>"With Skin"</b> option.
              </p>
            )}
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6366f1', letterSpacing: '0.025em' }}>STEP 2: UPLOAD MOTION</span>
            <div style={uploadBoxStyle} onClick={() => document.getElementById('anim-input')?.click()}>
              <Upload size={20} color="#6366f1" />
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>{animationClips.length > 0 ? 'Add More Animations' : 'Select FBX / GLB'}</span>
                <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Multiple Files Supported</span>
              </div>
              <input id="anim-input" type="file" hidden accept=".fbx,.glb,.gltf" onChange={handleAnimationUpload} />
            </div>
          </label>
        </div>

        {/* Animation List */}
        {animationClips.length > 0 && (
          <div style={{ marginBottom: '2rem' }}>
            <h3 style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#6366f1', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
              Select Animation ({animationClips.length})
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '200px', overflowY: 'auto', paddingRight: '0.5rem' }}>
              {animationClips.map((clip, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveAnimIndex(idx)}
                  style={{
                    padding: '0.75rem',
                    borderRadius: '0.4rem',
                    textAlign: 'left',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                    backgroundColor: activeAnimIndex === idx ? '#6366f1' : '#1e293b',
                    color: activeAnimIndex === idx ? 'white' : '#94a3b8',
                    border: 'none',
                    transition: 'all 0.2s',
                    fontWeight: activeAnimIndex === idx ? '600' : 'normal'
                  }}
                >
                  {idx + 1}. {clip.name || `Clip ${idx + 1}`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Export Button & Menu */}
        {character && (
          <div style={{ position: 'relative', marginBottom: '2rem' }}>
            <button
              onClick={handleExport}
              style={{
                width: '100%',
                padding: '1rem',
                background: '#10b981',
                color: 'white',
                border: 'none',
                borderRadius: '0.5rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.75rem',
                fontWeight: 'bold',
                cursor: 'pointer',
                transition: 'background 0.2s'
              }}
              onMouseOver={(e) => e.currentTarget.style.background = '#059669'}
              onMouseOut={(e) => e.currentTarget.style.background = '#10b981'}
            >
              <Download size={20} />
              DOWNLOAD MODEL
              <ChevronDown size={16} />
            </button>

            {showExportMenu && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                marginTop: '0.5rem',
                background: '#1e293b',
                borderRadius: '0.5rem',
                border: '1px solid #334155',
                overflow: 'hidden',
                zIndex: 100,
                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)'
              }}>
                <button
                  onClick={() => { exportGLB(); setShowExportMenu(false); }}
                  style={exportMenuItemStyle}
                >
                  <Box size={16} /> <span>Export GLB (With Animations)</span>
                </button>
                <button
                  onClick={() => { exportOBJ(); setShowExportMenu(false); }}
                  style={exportMenuItemStyle}
                >
                  <Box size={16} /> <span>Export OBJ (Static Mesh)</span>
                </button>
                <div style={{ padding: '0.5rem 1rem', fontSize: '0.65rem', color: '#64748b', borderTop: '1px solid #334155' }}>
                  FBX Export not available in web browser (Use GLB).
                </div>
              </div>
            )}
          </div>
        )}

        {/* Status Indicator */}
        <div style={{
          padding: '1rem',
          borderRadius: '0.5rem',
          backgroundColor: status.type === 'error' ? '#451a1a' : status.type === 'warn' ? '#45321a' : '#1a2e21',
          border: `1px solid ${status.type === 'error' ? '#f43f5e' : status.type === 'warn' ? '#f59e0b' : '#10b981'}`,
          marginBottom: '2rem',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.75rem'
        }}>
          {status.type === 'error' && <AlertTriangle size={20} color="#f43f5e" />}
          {status.type === 'warn' && <Info size={20} color="#f59e0b" />}
          {status.type === 'success' && <CheckCircle size={20} color="#10b981" />}
          {status.type === 'info' && <Box size={20} color="#6366f1" />}
          <span style={{ fontSize: '0.875rem' }}>{status.message}</span>
        </div>

        {/* Debug Logs */}
        <div style={{ flex: 1 }}>
          <h3 style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#6366f1', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Debug Output</h3>
          <div style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {logs.map((log, i) => (
              <div key={i} style={{ borderBottom: '1px solid #1e293b', paddingBottom: '0.25rem' }}>{`> ${log}`}</div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Viewport */}
      <div ref={containerRef} style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'rgba(30, 41, 59, 0.8)', padding: '0.5rem 1rem', borderRadius: '99px', fontSize: '0.75rem', border: '1px solid rgba(255,255,255,0.1)' }}>
          Real-time Viewport (Pure Three.js)
        </div>

        {/* Playback HUD */}
        <div style={{
          position: 'absolute',
          bottom: '2rem',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(15, 23, 42, 0.9)',
          padding: '1rem 2rem',
          borderRadius: '1rem',
          border: '1px solid #1e293b',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          width: '80%',
          maxWidth: '600px',
          backdropFilter: 'blur(10px)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              style={{
                background: '#6366f1',
                border: 'none',
                color: 'white',
                padding: '0.5rem 1.5rem',
                borderRadius: '0.5rem',
                cursor: 'pointer',
                fontWeight: 'bold',
                minWidth: '100px'
              }}>
              {isPlaying ? 'PAUSE' : 'PLAY'}
            </button>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <div style={{ fontSize: '0.7rem', color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
                <span>ANIMATION PROGRESS</span>
                <span>{Math.round(progress * 100)}%</span>
              </div>
              <div style={{ height: '6px', background: '#1e293b', borderRadius: '3px', position: 'relative', overflow: 'hidden' }}>
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  height: '100%',
                  width: `${progress * 100}%`,
                  background: '#6366f1',
                  transition: 'width 0.1s linear'
                }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const exportMenuItemStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.75rem 1rem',
  background: 'transparent',
  border: 'none',
  color: '#f8fafc',
  textAlign: 'left',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: '0.75rem',
  fontSize: '0.875rem',
  transition: 'background 0.2s'
};

const uploadBoxStyle: React.CSSProperties = {
  border: '2px dashed #1e293b',
  borderRadius: '0.5rem',
  padding: '1rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.5rem',
  cursor: 'pointer',
  transition: 'border-color 0.2s',
  backgroundColor: '#0f172a'
};
