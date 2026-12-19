import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Aperture,
  Camera,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SwitchCamera,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import api, { apiErrorMessage } from '../../services/api';

/**
 * Profile photo capture + editor modal.
 *
 * Views:
 *  - camera: live getUserMedia preview (front camera by default, switchable
 *    when the device has multiple cameras), capture -> editor.
 *  - editor: circular 1:1 crop preview rendered on canvas with zoom,
 *    drag-to-reposition and 90° rotation. The preview drawing is the SAME
 *    transform used to render the saved 512×512 file, so what you see is
 *    exactly what gets uploaded. Saving reuses Profile's existing
 *    PATCH /auth/me/avatar endpoint.
 *
 * Camera tracks are stopped on unmount, view switch, and modal close.
 */

const PREVIEW_SIZE = 640;
const OUTPUT_SIZE = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const isSwapped = (rotation) => Math.abs(Math.sin((rotation * Math.PI) / 180)) > 0.5;

const effectiveSize = (img, rotation) => {
  const swapped = isSwapped(rotation);
  return {
    w: swapped ? img.naturalHeight : img.naturalWidth,
    h: swapped ? img.naturalWidth : img.naturalHeight,
  };
};

const clampOffset = (offset, img, zoom, rotation) => {
  if (!img) return offset;
  const { w, h } = effectiveSize(img, rotation);
  const base = Math.max(PREVIEW_SIZE / w, PREVIEW_SIZE / h);
  const maxX = Math.max(0, (w * base * zoom - PREVIEW_SIZE) / 2);
  const maxY = Math.max(0, (h * base * zoom - PREVIEW_SIZE) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)),
    y: Math.min(maxY, Math.max(-maxY, offset.y)),
  };
};

/** Draw the image "cover fit" into a square canvas with the editor transform. */
const drawScene = (ctx, size, img, { zoom, offset, rotation }) => {
  const k = size / PREVIEW_SIZE;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, size, size);
  const { w, h } = effectiveSize(img, rotation);
  const base = Math.max(size / w, size / h);
  ctx.save();
  ctx.translate(size / 2 + offset.x * k, size / 2 + offset.y * k);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.scale(base * zoom, base * zoom);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();
};

const ToolButton = ({ onClick, disabled, label, title, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title || label}
    aria-label={label}
    className="btn-secondary flex-1 px-2 py-2 text-xs whitespace-nowrap disabled:opacity-50"
  >
    {children}
    <span className="ml-1.5 hidden whitespace-nowrap md:inline">{label}</span>
  </button>
);

/* ------------------------------------------------------------------ */
/* Photo editor                                                        */
/* ------------------------------------------------------------------ */

const PhotoEditor = ({ src, showRetake, onRetake, onCancel, onSaved }) => {
  const { t } = useTranslation();
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const dragRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setLoadError('');
    setSaveError('');
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
    imgRef.current = null;

    const img = new Image();
    // Existing avatars live on the backend origin; CORS is enabled there
    // so the canvas stays exportable in the edit-existing flow.
    if (/^https?:\/\//i.test(src || '')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        imgRef.current = img;
        setReady(true);
      }
    };
    img.onerror = () => {
      if (!cancelled) setLoadError(t('photo.loadError'));
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !ready) return;
    drawScene(canvas.getContext('2d'), PREVIEW_SIZE, img, { zoom, offset, rotation });
  }, [ready, zoom, offset, rotation]);

  const applyZoom = (nextZoom) => {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
    setZoom(z);
    setOffset((prev) => clampOffset(prev, imgRef.current, z, rotation));
  };

  const applyRotation = (nextRotation) => {
    const r = ((nextRotation % 360) + 360) % 360;
    setRotation(r);
    setOffset((prev) => clampOffset(prev, imgRef.current, zoom, r));
  };

  const resetTransforms = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
  };

  const onPointerDown = (e) => {
    if (!ready) return;
    dragRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startOffset: offset,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = PREVIEW_SIZE / rect.width;
    const next = {
      x: drag.startOffset.x + (e.clientX - drag.startX) * scale,
      y: drag.startOffset.y + (e.clientY - drag.startY) * scale,
    };
    setOffset(clampOffset(next, imgRef.current, zoom, rotation));
  };

  const endDrag = (e) => {
    if (dragRef.current && dragRef.current.id === e.pointerId) dragRef.current = null;
  };

  const handleSave = async () => {
    const img = imgRef.current;
    if (!img || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const out = document.createElement('canvas');
      out.width = OUTPUT_SIZE;
      out.height = OUTPUT_SIZE;
      drawScene(out.getContext('2d'), OUTPUT_SIZE, img, { zoom, offset, rotation });
      const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/jpeg', 0.88));
      if (!blob) throw new Error(t('photo.processImageError'));
      const file = new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' });
      const formData = new FormData();
      formData.append('avatar', file);
      const response = await api.patch('/auth/me/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      onSaved(response.data.data);
    } catch (error) {
      // Keep the editor state intact so the learner can retry without redoing edits.
      setSaveError(apiErrorMessage(error, { fallback: t('photo.uploadFailed') }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Scrollable editor area (circle + zoom/rotate tools) */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2 sm:px-6">
      {/* Circular crop preview — sized by viewport height too, so the
          whole editor fits on short screens without needing to scroll. */}
      <div
        className="relative mx-auto select-none"
        style={{ width: 'min(16rem, 34dvh)', height: 'min(16rem, 34dvh)' }}
      >
        {loadError ? (
          <div
            role="alert"
            className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-full border border-red-200 bg-red-50 p-6 text-center text-sm text-red-600"
          >
            <AlertCircle size={22} aria-hidden="true" />
            {loadError}
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              aria-label={t('photo.cropPreviewLabel')}
              className="block h-full w-full cursor-grab touch-none rounded-full shadow-glow ring-4 ring-primary-100 active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
            {/* Centre guides */}
            <div className="pointer-events-none absolute inset-0 rounded-full" aria-hidden="true">
              <div className="absolute left-1/2 top-3 h-[calc(100%-24px)] w-px -translate-x-1/2 bg-white/35" />
              <div className="absolute left-3 top-1/2 h-px w-[calc(100%-24px)] -translate-y-1/2 bg-white/35" />
            </div>
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-100" aria-hidden="true">
                <Loader2 size={26} className="animate-spin text-primary-500" />
              </div>
            )}
          </>
        )}
      </div>

      <p className="mt-2 text-center text-xs text-slate-500">
        {t('photo.dragHint')}
      </p>

      {/* Zoom slider */}
      <div className="mt-3 flex items-center gap-3">
        <ToolButton onClick={() => applyZoom(zoom - 0.25)} disabled={!ready || saving} label={t('photo.zoomOut')}>
          <ZoomOut size={15} aria-hidden="true" />
        </ToolButton>
        <input
          type="range"
          min={MIN_ZOOM * 100}
          max={MAX_ZOOM * 100}
          step={5}
          value={Math.round(zoom * 100)}
          disabled={!ready || saving}
          onChange={(e) => applyZoom(Number(e.target.value) / 100)}
          aria-label={t('photo.zoom')}
          className="w-full accent-indigo-600"
        />
        <ToolButton onClick={() => applyZoom(zoom + 0.25)} disabled={!ready || saving} label={t('photo.zoomIn')}>
          <ZoomIn size={15} aria-hidden="true" />
        </ToolButton>
      </div>

      {/* Rotate / reset / retake */}
      <div className="mt-2 flex items-center gap-2">
        <ToolButton onClick={() => applyRotation(rotation - 90)} disabled={!ready || saving} label={t('photo.rotateLeft')}>
          <RotateCcw size={15} aria-hidden="true" />
        </ToolButton>
        <ToolButton onClick={() => applyRotation(rotation + 90)} disabled={!ready || saving} label={t('photo.rotateRight')}>
          <RotateCw size={15} aria-hidden="true" />
        </ToolButton>
        <ToolButton onClick={resetTransforms} disabled={!ready || saving} label={t('photo.reset')}>
          <RefreshCw size={15} aria-hidden="true" />
        </ToolButton>
        {showRetake && (
          <ToolButton onClick={onRetake} disabled={saving} label={t('photo.retake')}>
            <Camera size={15} aria-hidden="true" />
          </ToolButton>
        )}
      </div>

      {saveError && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-600"
        >
          {saveError}
        </p>
      )}
      </div>

      {/* Actions — OUTSIDE the scroll area, pinned at the popup bottom so
          Save/Cancel are ALWAYS visible at any screen height. */}
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200/70 bg-white px-5 pb-5 pt-3 sm:px-6 sm:pb-6">
        <button type="button" onClick={onCancel} disabled={saving} className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-60">
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!ready || saving}
          className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60"
        >
          {saving ? (
            <>
              <Loader2 size={16} className="mr-2 animate-spin" aria-hidden="true" /> {t('photo.saving')}
            </>
          ) : (
            t('photo.savePhoto')
          )}
        </button>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Camera capture                                                      */
/* ------------------------------------------------------------------ */

const friendlyCameraError = (error, t) => {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return t('photo.cameraDenied');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return t('photo.cameraNotFound');
    case 'NotReadableError':
      return t('photo.cameraInUse');
    default:
      return t('photo.cameraUnavailable');
  }
};

const CameraCapture = ({ onCapture, onUploadInstead }) => {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const nativeInputRef = useRef(null);
  // Incremented on every (re)start and on unmount. An async start whose id
  // no longer matches has been superseded (React StrictMode double-effect,
  // facing-mode switch, modal close) and must stop its stream immediately
  // instead of attaching it to the screen or leaking an orphan camera.
  const runRef = useRef(0);

  const [facing, setFacing] = useState('user'); // front camera by default
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [canSwitch, setCanSwitch] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
  }, []);

  const start = useCallback(
    async (mode) => {
      const runId = (runRef.current += 1);
      const isCurrent = () => runRef.current === runId;

      stopStream();
      setError('');
      setStarting(true);

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        // Live preview is unavailable (e.g. opened over a LAN IP address
        // instead of HTTPS/localhost). offer the device camera app below.
        if (isCurrent()) {
          setError(t('photo.cameraSecureContext'));
          setStarting(false);
        }
        return;
      }

      // Lenient fallback chain: preferred constraints -> facing only ->
      // any camera. Permission errors abort immediately (retrying with
      // simpler constraints would not help and may re-prompt oddly).
      const attempts = [
        { video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false },
        { video: { facingMode: { ideal: mode } }, audio: false },
        { video: true, audio: false },
      ];

      let stream = null;
      let lastError = null;
      for (const constraints of attempts) {
        if (!isCurrent()) return;
        try {
          // eslint-disable-next-line no-await-in-loop
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastError = err;
          if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') break;
        }
      }

      if (!stream) {
        if (isCurrent()) {
          setError(friendlyCameraError(lastError, t));
          setStarting(false);
        }
        return;
      }

      // Superseded while the browser was opening the camera: release it.
      if (!isCurrent()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await Promise.race([
            video.play().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 2500)),
          ]);
        } catch (e) {
          /* muted+playsInline should allow playback */
        }
        // Wait until real frames/metadata exist so Capture never saves a
        // blank/black frame.
        if (video.readyState < 2 || !video.videoWidth) {
          await new Promise((resolve) => {
            const done = () => resolve();
            video.addEventListener('loadedmetadata', done, { once: true });
            video.addEventListener('playing', done, { once: true });
            setTimeout(done, 2500);
          });
        }
      }

      if (!isCurrent()) {
        stream.getTracks().forEach((track) => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        return;
      }

      setReady(true);
      setStarting(false);

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (isCurrent()) {
          setCanSwitch(devices.filter((d) => d.kind === 'videoinput').length > 1);
        }
      } catch (e) {
        if (isCurrent()) setCanSwitch(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    start(facing);
    return () => {
      // Invalidate any in-flight start, then release the camera.
      runRef.current += 1;
      stopStream();
    };
  }, [facing, attempt, start, stopStream]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !ready) return;
    if (!video.videoWidth || video.readyState < 2) {
      setError(t('photo.cameraStartingWait'));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      // Mirror front-camera shots so the saved photo matches the preview.
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0);
    onCapture(canvas.toDataURL('image/jpeg', 0.92));
  };

  // Fallback for devices/browsers where the live preview cannot open
  // (non-secure address, no getUserMedia): the OS camera app via a
  // capture-enabled file input. The taken photo then goes through the
  // same editor + save flow as every other photo.
  const handleNativeCaptureFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow taking another photo next time
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onCapture(reader.result);
    reader.onerror = () =>
      setError(t('photo.cameraReadError'));
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-navy-950"
        style={{ maxHeight: '40dvh' }}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label={t('photo.livePreviewLabel')}
          className="absolute inset-0 h-full w-full object-cover"
          style={facing === 'user' ? { transform: 'scaleX(-1)' } : undefined}
        />

        {starting && !ready && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white" aria-hidden="true">
            <Loader2 size={26} className="animate-spin" />
            <p className="text-sm font-medium">{t('photo.startingCamera')}</p>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-navy-950/85 p-6 text-center">
            <AlertCircle size={26} className="text-amber-300" aria-hidden="true" />
            <p role="alert" className="max-w-sm text-sm leading-relaxed text-white">
              {error}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setAttempt((a) => a + 1)}
                className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy transition-colors hover:bg-slate-100"
              >
                {t('photo.tryAgain')}
              </button>
              <button
                type="button"
                onClick={() => nativeInputRef.current?.click()}
                className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy transition-colors hover:bg-slate-100"
              >
                {t('photo.useCameraApp')}
              </button>
              <button
                type="button"
                onClick={onUploadInstead}
                className="rounded-lg border border-white/40 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
              >
                {t('photo.uploadPhotoInstead')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="justify-self-start">
          <button
            type="button"
            onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
            disabled={!canSwitch || starting}
            title={canSwitch ? t('photo.switchCameraFrontRear') : t('photo.oneCameraDetected')}
            aria-label={t('photo.switchCamera')}
            className="btn-secondary px-3 py-2.5 text-xs disabled:opacity-50"
          >
            <SwitchCamera size={16} className="mr-1.5" aria-hidden="true" /> {t('photo.switch')}
          </button>
        </div>

        <button
          type="button"
          onClick={handleCapture}
          disabled={!ready}
          aria-label={t('photo.capture')}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-primary-600 text-white shadow-glow transition-all hover:scale-105 hover:bg-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 disabled:opacity-40"
        >
          <Aperture size={26} aria-hidden="true" />
        </button>

        <div className="justify-self-end">
          <button type="button" onClick={onUploadInstead} className="btn-secondary px-3 py-2.5 text-xs">
            <Upload size={15} className="mr-1.5" aria-hidden="true" /> {t('photo.uploadInstead')}
          </button>
        </div>
      </div>

      <p className="mt-3 text-center text-xs leading-relaxed text-slate-500">
        {t('photo.cameraPrivacy')}
      </p>

      {/* Native camera-app fallback (used from the error state above when
          the live preview cannot open on this device/address). */}
      <input
        ref={nativeInputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={handleNativeCaptureFile}
        aria-label={t('photo.takePhotoWithCameraApp')}
      />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Modal shell                                                         */
/* ------------------------------------------------------------------ */

const ProfilePhotoModal = ({ open, view, src, source, onClose, onSaved, onUploadInstead }) => {
  const { t } = useTranslation();
  const [curView, setCurView] = useState(view);
  const [curSrc, setCurSrc] = useState(src);
  const [curSource, setCurSource] = useState(source);
  const closeRef = useRef(null);

  useEffect(() => {
    if (open) {
      setCurView(view);
      setCurSrc(src);
      setCurSource(source);
    }
  }, [open, view, src, source]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const isCamera = curView === 'camera';

  // Rendered in a portal on <body>: page ancestors may carry CSS
  // transforms (page animations), which would otherwise make the
  // fixed overlay position relative to a tall ancestor box instead of
  // the viewport — pushing the popup's bottom (incl. Save) off-screen
  // on short laptop screens.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isCamera ? t('photo.takePhotoDialogLabel') : t('photo.editTitle')}
        className="animate-fade-up flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift sm:rounded-3xl"
        style={{ maxHeight: '94dvh' }}
      >
        <div className="mb-4 flex shrink-0 items-start justify-between gap-3 px-5 pt-5 sm:px-6 sm:pt-6">
          <div>
            <h2 className="font-display text-lg font-bold text-navy">
              {isCamera ? t('photo.takeTitle') : t('photo.editTitle')}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isCamera
                ? t('photo.takeSubtitle')
                : t('photo.editSubtitle')}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {isCamera ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
            <CameraCapture
              onCapture={(dataUrl) => {
                setCurSrc(dataUrl);
                setCurSource('camera');
                setCurView('editor');
              }}
              onUploadInstead={onUploadInstead}
            />
          </div>
        ) : (
          <PhotoEditor
            src={curSrc}
            showRetake={curSource === 'camera'}
            onRetake={() => setCurView('camera')}
            onCancel={onClose}
            onSaved={onSaved}
          />
        )}
      </div>
    </div>,
    document.body
  );
};

export default ProfilePhotoModal;
