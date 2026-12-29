/**
 * Your own camera, in the browser version. Google's MediaPipe finds the face inside this
 * tab, and its files are served from this site, so no picture is sent anywhere.
 */
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { FaceReader } from './face.js';

const PREVIEW_WIDTH = 480;
const PREVIEW_INTERVAL_MS = 66;
const REASONS = {
  NotAllowedError: 'Your browser blocked the camera. Allow it in the address bar, then try again.',
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};

/**
 * MediaPipe reports its own usage to Google. Nothing here should talk to anyone, so requests to
 * other sites are answered with nothing. The page's security policy refuses them as well.
 */
const request = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  return url.origin === location.origin || url.protocol === 'blob:' || url.protocol === 'data:' ? request(input, init) : Promise.resolve(new Response(null, { status: 204 }));
};

let tracker = null;
function loadTracker() {
  tracker ||= (async () =>
    FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks('/vision'), {
      // The processor, not the graphics chip: it starts at once, and leaves the chip to draw the app.
      baseOptions: { modelAssetPath: '/vision/face_landmarker.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
    }))();
  tracker.catch(() => {
    tracker = null;
  });
  return tracker;
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The two numbers FaceReader needs. 13 and 14 are the inner lips; 10 and 152 the forehead and chin. */
function measure(result) {
  const points = result.faceLandmarks[0];
  if (!points) return null;
  const score = (name) => result.faceBlendshapes[0]?.categories.find((c) => c.categoryName === name)?.score ?? 0;
  return { eyes: (score('eyeBlinkLeft') + score('eyeBlinkRight')) / 2, lips: gap(points[13], points[14]) / gap(points[10], points[152]) };
}

/** Opens the camera and starts reading it. Resolves once pictures are arriving; `stop()` turns the light off. */
export async function openCamera({ signal, frame }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can\'t open a camera.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
  } catch (err) {
    throw new Error(REASONS[err.name] || 'The camera didn\'t start.');
  }
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
  let faces;
  try {
    [faces] = await Promise.all([loadTracker(), video.play()]);
  } catch {
    stop();
    throw new Error('Face tracking didn\'t load. Check your connection, then try again.');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const reader = new FaceReader(signal);
  let running = true;
  let drawn = 0;
  // Once per picture from the camera. The screen redraws more often, and counting those would flatter it.
  const next = (step) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(step) : setTimeout(step, 33));
  const step = () => {
    if (!running) return;
    const now = performance.now();
    if (video.videoWidth) {
      reader.frame(measure(faces.detectForVideo(video, now)), now);
      if (now - drawn >= PREVIEW_INTERVAL_MS) {
        drawn = now;
        canvas.width = PREVIEW_WIDTH;
        canvas.height = Math.round((PREVIEW_WIDTH * video.videoHeight) / video.videoWidth);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frame({ width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data });
      }
    }
    next(step);
  };
  next(step);
  const seconds = setInterval(() => reader.second(), 1000);

  return {
    stop() {
      running = false;
      clearInterval(seconds);
      stop();
    },
  };
}
