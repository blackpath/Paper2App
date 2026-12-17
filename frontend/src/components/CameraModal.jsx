import { useEffect, useRef, useState } from "react";
import Modal from "./Modal.jsx";

function mapCameraError(err) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser or use the file upload option instead.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device. Use the file upload option instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera is currently busy in another app. Close the other app or use file upload instead.";
  }
  return err?.message || "Could not start camera. Please use the file upload option instead.";
}

export default function CameraModal({ onClose, onCapture }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraError, setCameraError] = useState(null);
  const [capturedUrl, setCapturedUrl] = useState(null);
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [starting, setStarting] = useState(true);

  function stopStream() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  async function startCamera() {
    setCameraError(null);
    setStarting(true);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setStarting(false);
      setCameraError(
        "Live camera requires HTTPS or localhost. Please use the 'Native Camera' or file upload option instead."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      setCameraError(mapCameraError(err));
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => {
    startCamera();
    return () => {
      stopStream();
      if (capturedUrl) {
        URL.revokeObjectURL(capturedUrl);
      }
    };
  }, []);

  function handleCapture() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        setCapturedBlob(blob);
        setCapturedUrl(url);
        stopStream();
      },
      "image/jpeg",
      0.92
    );
  }

  function handleRetake() {
    if (capturedUrl) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedUrl(null);
    setCapturedBlob(null);
    startCamera();
  }

  function handleUsePhoto() {
    if (!capturedBlob) return;
    const file = new File([capturedBlob], `khata-${Date.now()}.jpg`, {
      type: "image/jpeg",
    });
    stopStream();
    onCapture(file);
  }

  function handleClose() {
    stopStream();
    onClose();
  }

  return (
    <Modal
      title="Take Khata Photo"
      subtitle="Position the entire handwritten page in frame."
      maxWidth="max-w-lg"
      onClose={handleClose}
    >
      <div className="space-y-4">
        {cameraError ? (
          <div
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
          >
            {cameraError}
          </div>
        ) : capturedUrl ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <img
              src={capturedUrl}
              alt="Captured khata preview"
              className="max-h-[60vh] w-full object-contain"
            />
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-black">
            {starting && (
              <div className="flex h-64 items-center justify-center text-sm text-slate-300">
                Starting camera...
              </div>
            )}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`max-h-[60vh] w-full object-contain ${
                starting ? "hidden" : "block"
              }`}
            />
          </div>
        )}

        <canvas ref={canvasRef} className="hidden" />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>

          {!cameraError && !capturedUrl && (
            <button
              type="button"
              disabled={starting}
              onClick={handleCapture}
              className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Capture
            </button>
          )}

          {capturedUrl && (
            <>
              <button
                type="button"
                onClick={handleRetake}
                className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Retake
              </button>
              <button
                type="button"
                onClick={handleUsePhoto}
                className="min-h-[44px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Use Photo &amp; Scan
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
