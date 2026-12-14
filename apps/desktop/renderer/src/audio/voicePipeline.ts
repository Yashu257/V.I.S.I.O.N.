export interface VoicePipelineCallbacks {
  onAudioLevel: (level: number) => void;
  onSpeechStart: () => void;
  onSpeechEnd: (wavBuffer: ArrayBuffer) => void;
  onBargeIn: () => void;
  onError: (message: string) => void;
}

export class VoiceAudioPipeline {
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private rafId: number | null = null;
  private activePlaybackSources = new Set<AudioBufferSourceNode>();
  private playbackQueue: Promise<void> = Promise.resolve();

  private isListening = false;
  private isMuted = false;
  private isAssistantSpeaking = false;
  private speechActive = false;
  private lastSpeechAt = 0;
  private recordedChunks: Float32Array[] = [];
  private vadThreshold = 0.024;
  private silenceDurationMs = 850;
  private bargeInEnabled = true;

  constructor(private readonly callbacks: VoicePipelineCallbacks) {}

  configure(opts: {
    muted?: boolean;
    bargeInEnabled?: boolean;
    silenceDurationMs?: number;
    vadThreshold?: number;
  }): void {
    if (opts.muted !== undefined) this.isMuted = opts.muted;
    if (opts.bargeInEnabled !== undefined) this.bargeInEnabled = opts.bargeInEnabled;
    if (opts.silenceDurationMs !== undefined) this.silenceDurationMs = opts.silenceDurationMs;
    if (opts.vadThreshold !== undefined) {
      // Map 0.1..0.95 UI threshold to RMS energy 0.01..0.06
      this.vadThreshold = 0.01 + opts.vadThreshold * 0.04;
    }
  }

  setAssistantSpeaking(speaking: boolean): void {
    this.isAssistantSpeaking = speaking;
  }

  async start(deviceId?: string, echoCancellation = true, noiseSuppression = true): Promise<void> {
    if (this.isListening) return;

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId && deviceId !== 'default' ? { exact: deviceId } : undefined,
          echoCancellation,
          noiseSuppression,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone permission denied';
      this.callbacks.onError(`Microphone access failed: ${msg}`);
      throw err;
    }

    this.audioCtx = new AudioContext();
    const source = this.audioCtx.createMediaStreamSource(this.micStream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 512;

    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.audioCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(this.analyser);
    this.analyser.connect(this.processor);
    this.processor.connect(silentGain);
    silentGain.connect(this.audioCtx.destination);

    this.processor.onaudioprocess = (event) => {
      if (!this.isListening || this.isMuted) return;
      const input = event.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / input.length);
      const now = performance.now();

      if (rms >= this.vadThreshold) {
        if (this.isAssistantSpeaking && this.bargeInEnabled) {
          this.stopPlayback();
          this.callbacks.onBargeIn();
        }
        if (!this.speechActive) {
          this.speechActive = true;
          this.recordedChunks = [];
          this.callbacks.onSpeechStart();
        }
        this.lastSpeechAt = now;
        this.recordedChunks.push(new Float32Array(input));
      } else if (this.speechActive) {
        this.recordedChunks.push(new Float32Array(input));
        if (now - this.lastSpeechAt >= this.silenceDurationMs) {
          this.speechActive = false;
          const chunks = this.recordedChunks;
          this.recordedChunks = [];
          const wav = encodeWav16k(chunks, this.audioCtx?.sampleRate ?? 48000);
          if (wav.byteLength > 3200) {
            this.callbacks.onSpeechEnd(wav);
          }
        }
      }
    };

    this.isListening = true;
    this.startLevelMeter();
  }

  private startLevelMeter(): void {
    const data = new Uint8Array(this.analyser?.frequencyBinCount ?? 256);
    const tick = () => {
      if (!this.isListening) return;
      if (this.analyser && !this.isMuted) {
        this.analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        this.callbacks.onAudioLevel(Math.min(1, rms * 4.5));
      } else {
        this.callbacks.onAudioLevel(0);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  enqueueWavPlayback(base64Audio: string): void {
    const binary = atob(base64Audio);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    this.playbackQueue = this.playbackQueue.then(async () => {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      const decoded = await this.audioCtx.decodeAudioData(bytes.buffer.slice(0));
      await new Promise<void>((resolve) => {
        if (!this.audioCtx) {
          resolve();
          return;
        }
        const src = this.audioCtx.createBufferSource();
        src.buffer = decoded;
        src.connect(this.audioCtx.destination);
        this.activePlaybackSources.add(src);
        src.onended = () => {
          this.activePlaybackSources.delete(src);
          resolve();
        };
        src.start();
      });
    });
  }

  stopPlayback(): void {
    for (const src of this.activePlaybackSources) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    this.activePlaybackSources.clear();
    this.playbackQueue = Promise.resolve();
    this.isAssistantSpeaking = false;
  }

  stop(): void {
    this.isListening = false;
    this.speechActive = false;
    this.recordedChunks = [];
    this.stopPlayback();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.processor?.disconnect();
    this.processor = null;
    this.analyser?.disconnect();
    this.analyser = null;
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.callbacks.onAudioLevel(0);
  }
}

function encodeWav16k(chunks: Float32Array[], sourceSampleRate: number): ArrayBuffer {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  const ratio = sourceSampleRate / targetRate;
  const targetLen = Math.max(1, Math.floor(merged.length / ratio));
  const pcm16 = new Int16Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const sample = merged[Math.min(merged.length - 1, Math.floor(i * ratio))];
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + pcm16.byteLength);
  const view = new DataView(buffer);
  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm16.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm16.byteLength, true);
  new Int16Array(buffer, 44).set(pcm16);
  return buffer;
}
