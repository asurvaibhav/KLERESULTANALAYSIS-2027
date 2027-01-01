import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { RotateCcw, X } from 'lucide-react';
import Cropper, { type Area, type Point } from 'react-easy-crop';
import { Button } from '@/src/components/ui/Button';
import { cn } from '@/src/lib/format';
import { getModalPanelVariants, MOTION_DURATIONS } from '@/src/lib/motion';
import {
  PROFILE_MEDIA_LIMITS,
  type CropAreaPixels,
  type ProfileMediaKind,
} from '@/src/services/profileMediaService';

export interface ProfileCropModalProps {
  open: boolean;
  kind: ProfileMediaKind;
  imageSrc: string | null;
  saving?: boolean;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
  onSave: (cropPixels: CropAreaPixels, objectPosition: string, zoom: number) => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ProfileCropModal: React.FC<ProfileCropModalProps> = ({
  open,
  kind,
  imageSrc,
  saving = false,
  returnFocusRef,
  onCancel,
  onSave,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);

  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<CropAreaPixels | null>(null);
  const [croppedAreaPercent, setCroppedAreaPercent] = useState<Area | null>(null);

  const isAvatar = kind === 'avatar';
  const limits = PROFILE_MEDIA_LIMITS[kind];

  useEffect(() => {
    if (!open) return;
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setCroppedAreaPercent(null);
  }, [open, imageSrc, kind]);

  // Capture focus on open, trap focus inside modal, handle Esc, restore focus on close
  useEffect(() => {
    if (!open) return;
    previousActiveRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!saving) {
          e.preventDefault();
          onCancel();
        }
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      const triggerEl = returnFocusRef?.current ?? previousActiveRef.current;
      if (triggerEl && typeof triggerEl.focus === 'function') {
        window.setTimeout(() => triggerEl.focus(), 0);
      }
    };
  }, [open, saving, onCancel, returnFocusRef]);

  // Draw live cropped preview onto preview canvas
  useEffect(() => {
    if (!open || !imageSrc || !croppedAreaPixels || !previewCanvasRef.current) {
      return;
    }
    const canvas = previewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sx = Math.max(0, croppedAreaPixels.x);
      const sy = Math.max(0, croppedAreaPixels.y);
      const sw = Math.max(1, croppedAreaPixels.width);
      const sh = Math.max(1, croppedAreaPixels.height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    };
    img.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [open, imageSrc, croppedAreaPixels]);

  const handleCropComplete = useCallback(
    (areaPercent: Area, areaPixels: Area) => {
      setCroppedAreaPercent(areaPercent);
      setCroppedAreaPixels({
        x: areaPixels.x,
        y: areaPixels.y,
        width: areaPixels.width,
        height: areaPixels.height,
      });
    },
    []
  );

  const handleReset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
  };

  const handleConfirm = () => {
    if (!croppedAreaPixels) return;
    const posX = croppedAreaPercent
      ? Math.round(croppedAreaPercent.x + croppedAreaPercent.width / 2)
      : 50;
    const posY = croppedAreaPercent
      ? Math.round(croppedAreaPercent.y + croppedAreaPercent.height / 2)
      : 50;
    onSave(croppedAreaPixels, `${posX}% ${posY}%`, zoom);
  };

  return (
    <AnimatePresence>
      {open && imageSrc && (
        <motion.div
          key="crop-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATIONS.fast }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="crop-dialog-title"
          aria-describedby="crop-dialog-description"
          onClick={() => {
            if (!saving) onCancel();
          }}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            variants={getModalPanelVariants(prefersReducedMotion)}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white rounded-[20px] shadow-card-hover border border-[#EDEDED] flex flex-col max-h-[92vh] focus:outline-none overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#ECECEC]">
              <div>
                <h2
                  id="crop-dialog-title"
                  className="text-[18px] leading-[26px] font-bold text-ink-900"
                >
                  {isAvatar ? 'Adjust profile picture' : 'Adjust profile banner'}
                </h2>
                <p
                  id="crop-dialog-description"
                  className="text-[13px] text-ink-500 mt-0.5"
                >
                  {isAvatar
                    ? `Drag to reposition and zoom. Saved as ${limits.outputWidth} × ${limits.outputHeight} px.`
                    : `Drag to reposition and zoom. Saved as ${limits.outputWidth} × ${limits.outputHeight} px (4:1).`}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                aria-label="Close crop dialog"
                className="h-10 w-10 rounded-[10px] flex items-center justify-center text-ink-500 hover:bg-[#F4F4F5] hover:text-ink-900 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1">
              <div className="relative w-full h-[260px] sm:h-[300px] rounded-[14px] overflow-hidden bg-[#1A1A1A] border border-[#ECECEC]">
                <Cropper
                  image={imageSrc}
                  crop={crop}
                  zoom={zoom}
                  minZoom={1}
                  maxZoom={3}
                  aspect={limits.aspect}
                  cropShape={isAvatar ? 'round' : 'rect'}
                  showGrid={!isAvatar}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={handleCropComplete}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                {/* Zoom controls */}
                <div className="sm:col-span-7 space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <label
                      htmlFor="profile-crop-zoom"
                      className="font-bold text-ink-700"
                    >
                      Zoom
                    </label>
                    <span className="font-bold text-ink-900 tabular-nums">
                      {zoom.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    id="profile-crop-zoom"
                    aria-label="Zoom"
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-primary-500 cursor-pointer h-2"
                  />
                  <div className="flex justify-between text-[11px] text-ink-500 tabular-nums">
                    <span>1.0×</span>
                    <span>2.0×</span>
                    <span>3.0×</span>
                  </div>
                </div>

                {/* Live output preview */}
                <div className="sm:col-span-5 flex flex-col items-start sm:items-end gap-1.5">
                  <span className="text-[12px] font-bold text-ink-500">
                    Live preview
                  </span>
                  <div
                    className={cn(
                      'overflow-hidden border border-[#ECECEC] bg-[#F4F4F5] shadow-sm flex items-center justify-center',
                      isAvatar
                        ? 'h-20 w-20 rounded-full ring-2 ring-white'
                        : 'w-full sm:w-[220px] aspect-[4/1] rounded-[10px]'
                    )}
                  >
                    <canvas
                      ref={previewCanvasRef}
                      width={isAvatar ? 160 : 320}
                      height={isAvatar ? 160 : 80}
                      aria-label="Cropped live preview"
                      className="h-full w-full block"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-[#ECECEC] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={handleReset}
                disabled={saving}
              >
                Reset
              </Button>
              <div className="flex items-center gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onCancel}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={saving}
                  disabled={!croppedAreaPixels}
                  onClick={handleConfirm}
                >
                  Save
                </Button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
