import React, { useState, useRef } from 'react';
import { IconUpload, IconMusicNote, IconAlertTriangle } from '../../constants';
import { generateAfrobeatsDemoBuffer } from '../../utils/demoTrackGenerator';
import Button from '../Button';

export interface LoadedToolAudio {
  file?: File;
  name: string;
  sizeBytes?: number;
  buffer: AudioBuffer;
  isDemo?: boolean;
}

interface ToolAudioDropzoneProps {
  ctaLabel?: string;
  helperText?: string;
  isBusy?: boolean;
  busyLabel?: string;
  onAudioReady: (audio: LoadedToolAudio) => void;
}

const MAX_BYTES = 180 * 1024 * 1024; // 180 MB

const ToolAudioDropzone: React.FC<ToolAudioDropzoneProps> = ({
  ctaLabel = 'Drop your WAV, MP3, FLAC, or M4A file here',
  helperText = 'Runs privately in your browser. Zero upload wait.',
  isBusy = false,
  busyLabel = 'Analyzing audio...',
  onAudioReady,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const decodeFile = async (file: File) => {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError('File exceeds 180 MB. Export a 24-bit WAV or MP3 under 180 MB.');
      return;
    }

    setIsDecoding(true);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const arrayBuf = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arrayBuf);
      onAudioReady({
        file,
        name: file.name,
        sizeBytes: file.size,
        buffer,
        isDemo: false,
      });
    } catch {
      setError('Could not decode that audio file. Try a standard WAV, MP3, FLAC, or M4A file.');
    } finally {
      setIsDecoding(false);
      ctx.close().catch(() => {});
    }
  };

  const handleLoadDemo = () => {
    setError(null);
    setIsDecoding(true);
    setTimeout(() => {
      try {
        const buffer = generateAfrobeatsDemoBuffer(44100);
        onAudioReady({
          name: 'Lagos_Nights_Unmastered_Demo.wav',
          buffer,
          isDemo: true,
        });
      } catch {
        setError('Unable to generate demo audio in this browser.');
      } finally {
        setIsDecoding(false);
      }
    }, 20);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) decodeFile(file);
  };

  const loading = isDecoding || isBusy;

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !loading && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !loading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-7 sm:p-10 text-center transition-all cursor-pointer ${
          isDragging
            ? 'border-[#141413] bg-surface'
            : 'border-hairline bg-white hover:border-stone-400'
        } ${loading ? 'opacity-75 pointer-events-none' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.flac,.m4a,.aac,.ogg,.aiff"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) decodeFile(f);
            e.target.value = '';
          }}
        />

        <div className="w-12 h-12 rounded-xl bg-surface border border-hairline flex items-center justify-center mx-auto mb-4 text-[#141413]">
          {loading ? (
            <span className="w-5 h-5 border-2 border-[#141413] border-t-transparent rounded-full animate-spin" />
          ) : (
            <IconUpload className="w-5 h-5" />
          )}
        </div>

        <p className="text-base sm:text-lg font-heading font-bold text-[#141413] mb-1">
          {loading ? busyLabel : ctaLabel}
        </p>
        <p className="text-xs sm:text-sm text-stone-500 max-w-md mx-auto mb-5">{helperText}</p>

        <div
          className="flex flex-wrap items-center justify-center gap-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
          >
            Choose Audio File
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={loading}
            leftIcon={<IconMusicNote className="w-3.5 h-3.5" />}
            onClick={handleLoadDemo}
          >
            Try Demo Song
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
        >
          <IconAlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};

export default ToolAudioDropzone;
