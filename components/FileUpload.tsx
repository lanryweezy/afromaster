import React, { useState, useCallback } from 'react';
import { useDropzone, FileRejection } from 'react-dropzone';
import { analyticsService } from '../services/analyticsService';
import { IconUpload, IconMusicNote, IconXCircle } from '../constants';

interface FileUploadProps {
  onFilesAccepted: (files: File[]) => void;
  existingFile?: { name: string; size?: number; duration?: number } | File | null;
  onFileCleared?: () => void;
  label?: string;
  sublabel?: string;
  id?: string;
  multiple?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

const formatDuration = (seconds?: number): string => {
  if (seconds === undefined || isNaN(seconds)) return '';
  const minutes = Math.floor(seconds / 60);
  const rem = Math.floor(seconds % 60);
  return `${minutes}:${rem < 10 ? '0' : ''}${rem}`;
};

const AUDIO_ACCEPT = {
  'audio/wav': ['.wav'],
  'audio/x-wav': ['.wav'],
  'audio/wave': ['.wav'],
  'audio/mpeg': ['.mp3'],
  'audio/mp3': ['.mp3'],
  'audio/flac': ['.flac'],
  'audio/x-flac': ['.flac'],
  'audio/aiff': ['.aiff', '.aif'],
  'audio/x-aiff': ['.aiff', '.aif'],
  'audio/mp4': ['.m4a', '.mp4'],
  'audio/x-m4a': ['.m4a'],
  'audio/aac': ['.aac', '.m4a'],
  'audio/ogg': ['.ogg', '.oga', '.opus'],
  'audio/opus': ['.opus', '.ogg'],
  'application/ogg': ['.ogg', '.opus'],
  'audio/webm': ['.webm'],
  'audio/3gpp': ['.3gp'],
};

const FileUpload: React.FC<FileUploadProps> = ({
  onFilesAccepted,
  existingFile,
  onFileCleared,
  label,
  sublabel,
  id = 'audio-file-upload',
  multiple = false,
  compact = false,
  disabled = false,
}) => {
  const [error, setError] = useState<string | null>(null);

  const onDrop = useCallback(
    (acceptedFiles: File[], rejections: FileRejection[]) => {
      setError(null);
      if (rejections.length > 0 && acceptedFiles.length === 0) {
        const msg =
          rejections[0].errors[0]?.message ||
          'Unsupported file format. Please upload WAV, FLAC, AIFF, MP3, M4A, or OGG.';
        setError(msg);
        analyticsService.trackError('file_upload_rejection', msg, 'upload');
        return;
      }

      if (acceptedFiles.length > 0) {
        const list = multiple ? acceptedFiles : [acceptedFiles[0]];
        list.forEach((f) => analyticsService.trackFileUpload(f.size, f.type));
        onFilesAccepted(list);
      }
    },
    [multiple, onFilesAccepted]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: AUDIO_ACCEPT,
    multiple,
    disabled,
    onDragEnter: undefined,
    onDragOver: undefined,
    onDragLeave: undefined,
  });

  const displayFile =
    existingFile instanceof File
      ? { name: existingFile.name, size: existingFile.size }
      : existingFile || null;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-stone-600 mb-2">
          {label}
        </label>
      )}

      {!displayFile ? (
        <div
          {...getRootProps()}
          className={`rounded-xl border border-dashed text-center transition-all duration-150 cursor-pointer group ${
            compact ? 'p-4' : 'p-8 sm:p-12'
          } ${
            disabled ? 'opacity-50 cursor-not-allowed' : ''
          } ${
            isDragActive
              ? 'border-primary bg-primary-muted'
              : 'border-[#ccc6ba] bg-canvas hover:border-[#141413] hover:bg-surface/60'
          }`}
        >
          <input {...getInputProps()} id={id} />
          <div className="flex flex-col items-center">
            <div
              className={`rounded-lg bg-white border border-hairline flex items-center justify-center text-[#141413] group-hover:bg-[#141413] group-hover:text-white transition-colors ${
                compact ? 'w-9 h-9 mb-2' : 'w-11 h-11 mb-3.5'
              }`}
            >
              <IconUpload className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
            </div>

            {isDragActive ? (
              <p className="text-sm font-medium text-primary">
                Drop {multiple ? 'files' : 'file'}
              </p>
            ) : (
              <>
                <p className={`${compact ? 'text-xs' : 'text-base'} font-semibold text-[#141413]`}>
                  {sublabel || `Drop your song here or click to browse`}
                </p>
                {!compact && (
                  <p className="text-xs text-stone-500 mt-1.5 font-mono">
                    WAV · FLAC · MP3 · M4A
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-surface border border-hairline">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#141413] flex items-center justify-center text-white shrink-0">
              <IconMusicNote className="w-4 h-4" />
            </div>
            <div className="min-w-0 text-left">
              <p className="text-sm font-medium text-[#141413] truncate" title={displayFile.name}>
                {displayFile.name}
              </p>
              <p className="text-xs text-stone-500 font-mono">
                {displayFile.size ? `${(displayFile.size / (1024 * 1024)).toFixed(2)} MB` : 'Ready'}
                {displayFile.duration ? ` · ${formatDuration(displayFile.duration)}` : ''}
              </p>
            </div>
          </div>
          {onFileCleared && (
            <button
              type="button"
              onClick={onFileCleared}
              className="p-1.5 rounded-lg text-stone-500 hover:text-red-600 hover:bg-white transition-colors cursor-pointer shrink-0"
              aria-label="Remove file"
            >
              <IconXCircle className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="mt-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
};

export default FileUpload;
