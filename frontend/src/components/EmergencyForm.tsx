/**
 * B2B EHS Field Intake Form (Zero-Login Worker View)
 *
 * Designed for stressed frontline workers on industrial sites (Apex Plant B — Bengaluru):
 * supports Emergency vs Near-Miss mode, hybrid multilingual voice capture (free Web Speech
 * dictation + 15s compressed audio fallback), 5 icon-coded EHS hazard presets, photo
 * upload, and GPS / Plant B preset / manual coordinates.
 */
import React, { useState, useCallback, ChangeEvent, useRef, useEffect } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { AudioPayload, Location, ReportMode, VoiceLanguage } from '../types';
import { audioBlobToPayload } from '../services/geminiService';
import { BoltIcon } from './icons/BoltIcon';
import { CameraIcon } from './icons/CameraIcon';
import { FlameIcon } from './icons/FlameIcon';
import { FlaskHazardIcon } from './icons/FlaskHazardIcon';
import { MachineryCrushIcon } from './icons/MachineryCrushIcon';
import { MapPinIcon } from './icons/MapPinIcon';
import { MedicalCrossIcon } from './icons/MedicalCrossIcon';
import { MicrophoneIcon } from './icons/MicrophoneIcon';

export interface EmergencySubmitOptions {
  audio?: AudioPayload | null;
  language?: VoiceLanguage;
  reportMode?: ReportMode;
}

interface EmergencyFormProps {
  onSubmit: (
    description: string,
    image: File | null,
    location: Location | null,
    options?: EmergencySubmitOptions
  ) => void;
}

interface HazardPreset {
  id: string;
  label: string;
  hint: string;
  accentClass: string;
  iconBgClass: string;
  icon: React.ReactNode;
  template: string;
}

const MAX_AUDIO_RECORDING_SECONDS = 15;

/**
 * Five icon-coded industrial EHS hazard cards aligned to deterministic
 * critical escalation rules and Apex Plant B SOPs.
 */
export const EHS_HAZARD_CARDS: HazardPreset[] = [
  {
    id: 'ehs-chemical',
    label: 'Chemical / Gas',
    hint: 'Spill, fumes, splash',
    accentClass: 'border-amber-500/50 text-amber-300',
    iconBgClass: 'bg-amber-500/15',
    icon: <FlaskHazardIcon className="h-6 w-6 text-amber-300 shrink-0" />,
    template:
      'Chemical spill or toxic gas leak detected on site. Workers nearby may have fume or eye/skin exposure.',
  },
  {
    id: 'ehs-electrical',
    label: 'Electrical / Arc',
    hint: 'Shock, live wire, panel',
    accentClass: 'border-orange-500/50 text-orange-300',
    iconBgClass: 'bg-orange-500/15',
    icon: <BoltIcon className="h-6 w-6 text-orange-300 shrink-0" />,
    template:
      'High-voltage electric shock or arc flash incident near equipment. Power may still be live.',
  },
  {
    id: 'ehs-machinery',
    label: 'Machinery / Crush',
    hint: 'Forklift, conveyor, trap',
    accentClass: 'border-red-500/50 text-red-300',
    iconBgClass: 'bg-red-500/15',
    icon: <MachineryCrushIcon className="h-6 w-6 text-red-300 shrink-0" />,
    template:
      'Worker trapped or crushed by industrial machinery or forklift. Emergency stop and urgent rescue needed.',
  },
  {
    id: 'ehs-fire',
    label: 'Fire / Smoke',
    hint: 'Flames, ignition, heat',
    accentClass: 'border-rose-500/50 text-rose-300',
    iconBgClass: 'bg-rose-500/15',
    icon: <FlameIcon className="h-6 w-6 text-rose-300 shrink-0" />,
    template:
      'Active fire or heavy smoke inside plant work zone with personnel potentially nearby.',
  },
  {
    id: 'ehs-medical',
    label: 'Fall / Medical',
    hint: 'Collapse, cut, fracture',
    accentClass: 'border-cyan-500/50 text-cyan-300',
    iconBgClass: 'bg-cyan-500/15',
    icon: <MedicalCrossIcon className="h-6 w-6 text-cyan-300 shrink-0" />,
    template:
      'Worker collapsed or fell from height with suspected trauma, chest pain, or breathing distress.',
  },
];

const VOICE_LANGUAGES: Array<{ id: Extract<VoiceLanguage, 'en-IN' | 'hi-IN'>; label: string; speechLocale: string }> = [
  { id: 'en-IN', label: 'English', speechLocale: 'en-IN' },
  { id: 'hi-IN', label: 'हिन्दी (Hindi)', speechLocale: 'hi-IN' },
];

const PLANT_B_LOCATION: Location = { latitude: 12.9716, longitude: 77.5946 };

const SpeechRecognitionApi =
  typeof window !== 'undefined'
    ? (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition
    : null;

/**
 * Renders the voice-first industrial EHS intake screen with Emergency vs Near-Miss modes,
 * hybrid multilingual voice capture, 1-tap hazard presets, image upload, and GPS controls.
 *
 * Args:
 *     props (EmergencyFormProps): Submission callback invoked when text or audio and location are valid.
 *
 * Returns:
 *     React.ReactElement: Accessible, above-the-fold field safety intake form.
 */
export const EmergencyForm: React.FC<EmergencyFormProps> = ({ onSubmit }) => {
  const { lang, t } = useLanguage();
  const [reportMode, setReportMode] = useState<ReportMode>('emergency');
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>(lang === 'hi' ? 'hi-IN' : 'en-IN');

  // Keep default voice dictation language aligned when user switches the site language toggle.
  useEffect(() => {
    setVoiceLang(lang === 'hi' ? 'hi-IN' : 'en-IN');
  }, [lang]);

  const hazardCopyById: Record<string, { label: string; hint: string; template: string }> = {
    'ehs-chemical': t.form.hazards.chemical,
    'ehs-electrical': t.form.hazards.electrical,
    'ehs-machinery': t.form.hazards.machinery,
    'ehs-fire': t.form.hazards.fire,
    'ehs-medical': t.form.hazards.medical,
  };
  const [description, setDescription] = useState<string>('');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);

  const [isListening, setIsListening] = useState<boolean>(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [audioPayload, setAudioPayload] = useState<AudioPayload | null>(null);
  const [audioDurationLabel, setAudioDurationLabel] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [location, setLocation] = useState<Location | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [showManualLocation, setShowManualLocation] = useState<boolean>(false);
  const [manualLat, setManualLat] = useState<string>('');
  const [manualLng, setManualLng] = useState<string>('');

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordCapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasWebSpeech = Boolean(SpeechRecognitionApi);
  const hasMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  // Clean up any active speech or media recording resources when unmounting.
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop?.();
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (recordCapTimeoutRef.current) clearTimeout(recordCapTimeoutRef.current);
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const stopAudioRecording = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordCapTimeoutRef.current) {
      clearTimeout(recordCapTimeoutRef.current);
      recordCapTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecordingAudio(false);
  }, []);

  const startAudioRecording = async () => {
    if (!hasMediaRecorder) {
      setVoiceError(t.form.audioUnavailable);
      return;
    }
    setVoiceError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      const startedAt = Date.now();
      setRecordingSeconds(0);
      setIsRecordingAudio(true);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        if (blob.size > 0) {
          const payload = await audioBlobToPayload(blob);
          setAudioPayload(payload);
          setAudioDurationLabel(`${elapsedSec}s clip ready`);
        }
      };

      recorder.start();
      recordTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => Math.min(MAX_AUDIO_RECORDING_SECONDS, prev + 1));
      }, 1000);
      // Enforce 15s cap to keep multimodal audio payload <2 MB and AI COGS <$0.01/triage.
      recordCapTimeoutRef.current = setTimeout(() => {
        stopAudioRecording();
      }, MAX_AUDIO_RECORDING_SECONDS * 1000);
    } catch {
      setVoiceError(t.form.micDenied);
      setIsRecordingAudio(false);
    }
  };

  const toggleVoiceCapture = () => {
    setVoiceError(null);

    // Fall back to MediaRecorder whenever Web Speech API is unavailable in the browser.
    if (!hasWebSpeech) {
      if (isRecordingAudio) {
        stopAudioRecording();
      } else {
        void startAudioRecording();
      }
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const rec = new SpeechRecognitionApi();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = VOICE_LANGUAGES.find((l) => l.id === voiceLang)?.speechLocale || 'en-IN';
    rec.onresult = (event: any) => {
      let finalTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        }
      }
      if (finalTranscript) {
        setDescription((prev) => (prev ? `${prev.trim()} ${finalTranscript.trim()}` : finalTranscript.trim()));
      }
    };
    rec.onerror = () => {
      setIsListening(false);
      setVoiceError(t.form.dictationStopped);
    };
    rec.onend = () => {
      setIsListening(false);
    };
    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
  };

  const handleSelectPreset = (preset: HazardPreset) => {
    setSelectedPresetId(preset.id);
    setDescription(preset.template);
  };

  const processImageFile = (file: File) => {
    setImageError(null);
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setImageError(t.form.photoTypeError);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setImageError(t.form.photoSizeError);
      return;
    }
    setImage(file);
    setImagePreview(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null);
  };

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processImageFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processImageFile(e.dataTransfer.files[0]);
    }
  };

  const getLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError(t.form.geoNotSupported);
      setShowManualLocation(true);
      return;
    }
    setIsLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setIsLocating(false);
        setShowManualLocation(false);
      },
      (error) => {
        setLocationError(error.message);
        setIsLocating(false);
        setShowManualLocation(true);
      }
    );
  }, []);

  const handleUsePlantLocation = () => {
    setLocation(PLANT_B_LOCATION);
    setLocationError(null);
    setShowManualLocation(false);
  };

  const handleManualLocationSubmit = () => {
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setLocationError(t.form.invalidCoords);
      return;
    }
    setLocation({ latitude: lat, longitude: lng });
    setLocationError(null);
  };

  const trimmedLength = description.trim().length;
  const hasVoiceOrText = trimmedLength >= 10 || Boolean(audioPayload);
  const canSubmit = hasVoiceOrText && Boolean(location);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(description.trim(), image, location, {
      audio: audioPayload,
      language: voiceLang,
      reportMode,
    });
  };

  const voiceModeLabel = !hasWebSpeech
    ? t.form.voiceClipReady
    : t.form.voiceLiveReady;

  return (
    <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
      {/* Top Bar: Simple Worker Mode Switch (Emergency Now vs Unsafe Spot / Hazard) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-700/80 pb-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white">{t.form.title}</h2>
          <p className="text-xs text-slate-400">
            {t.form.subtitle}
          </p>
        </div>
        <div
          role="group"
          aria-label="Report mode"
          className="inline-flex rounded-lg bg-slate-900 p-1 border border-slate-700 self-start"
        >
          <button
            type="button"
            aria-pressed={reportMode === 'emergency'}
            onClick={() => setReportMode('emergency')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              reportMode === 'emergency'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.form.emergencyNow}
          </button>
          <button
            type="button"
            aria-pressed={reportMode === 'near_miss'}
            onClick={() => setReportMode('near_miss')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              reportMode === 'near_miss'
                ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-500/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.form.reportHazard}
          </button>
        </div>
      </div>

      {/* Hero Multilingual Voice Panel (Above the Fold) */}
      <div className="rounded-xl bg-slate-900/70 border border-slate-700 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Voice language">
            {VOICE_LANGUAGES.map((vLang) => (
              <button
                key={vLang.id}
                type="button"
                aria-pressed={voiceLang === vLang.id}
                onClick={() => setVoiceLang(vLang.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                  voiceLang === vLang.id
                    ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                    : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-slate-500'
                }`}
              >
                {vLang.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-400">{voiceModeLabel}</span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <button
            type="button"
            onClick={toggleVoiceCapture}
            disabled={!hasWebSpeech && !hasMediaRecorder}
            className={`min-h-[46px] flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              isListening || isRecordingAudio
                ? 'bg-amber-500/20 border-amber-400 text-amber-200 animate-pulse'
                : 'bg-cyan-600/20 hover:bg-cyan-600/30 border-cyan-500/60 text-cyan-100'
            }`}
          >
            <MicrophoneIcon className="h-6 w-6" />
            <span>
              {isRecordingAudio
                ? t.form.stopRecording(recordingSeconds, MAX_AUDIO_RECORDING_SECONDS)
                : isListening
                ? t.form.listeningStop
                : !hasWebSpeech
                ? t.form.recordClip15s
                : t.form.tapToSpeak}
            </span>
          </button>

          {hasMediaRecorder && hasWebSpeech && (
            <button
              type="button"
              onClick={() => (isRecordingAudio ? stopAudioRecording() : void startAudioRecording())}
              className="min-h-[46px] px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 transition-colors"
            >
              {isRecordingAudio ? t.form.stopAudio : t.form.record15sAudio}
            </button>
          )}
        </div>

        {audioDurationLabel && (
          <div className="flex items-center justify-between rounded-md bg-emerald-500/10 border border-emerald-500/40 px-3 py-1.5 text-xs text-emerald-200">
            <span>{t.form.audioAttached(audioDurationLabel)}</span>
            <button
              type="button"
              onClick={() => {
                setAudioPayload(null);
                setAudioDurationLabel(null);
              }}
              className="text-emerald-300 hover:text-white underline ml-2"
            >
              {t.form.remove}
            </button>
          </div>
        )}

        {voiceError && (
          <p className="text-xs text-amber-300" role="status">
            {voiceError}
          </p>
        )}
      </div>

      {/* 5 Icon-Coded EHS Hazard Presets */}
      <div>
        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">
          {t.form.whatHappened}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {EHS_HAZARD_CARDS.map((preset) => {
            const isSelected = selectedPresetId === preset.id;
            const localized = hazardCopyById[preset.id];
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  handleSelectPreset({
                    ...preset,
                    template: localized?.template ?? preset.template,
                  })
                }
                className={`min-h-[76px] px-3 py-2.5 rounded-lg border text-left transition-colors flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? 'bg-cyan-600/25 border-cyan-400 text-white'
                    : `bg-slate-800/80 hover:bg-slate-700/80 ${preset.accentClass}`
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`p-1.5 rounded-md ${preset.iconBgClass}`}>{preset.icon}</span>
                </div>
                <div>
                  <div className="font-semibold text-xs sm:text-sm text-slate-100 leading-tight">
                    {localized?.label ?? preset.label}
                  </div>
                  <span className="text-[11px] text-slate-400 block mt-0.5">{localized?.hint ?? preset.hint}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Incident Description */}
      <div>
        <label htmlFor="description" className="block text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
          {t.form.describeLabel} {audioPayload ? t.form.describeOptional : ''}
        </label>
        <textarea
          id="description"
          rows={3}
          className="w-full bg-slate-900/70 border border-slate-600 rounded-lg p-3 text-sm text-slate-100 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 transition-colors"
          placeholder={t.form.describePlaceholder}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (selectedPresetId) setSelectedPresetId(null);
          }}
          required={!audioPayload}
        />
        {description.length > 0 && trimmedLength < 10 && !audioPayload && (
          <p className="mt-1 text-xs text-amber-400" role="alert">
            {t.form.minCharsError(10 - trimmedLength)}
          </p>
        )}
      </div>

      {/* Compact Photo + Location Utility Strip (Visible Near/Above Fold) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Photo Upload / Dropzone */}
        <div
          className={`rounded-lg border border-dashed p-3 transition-colors ${
            isDragging ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-600 bg-slate-900/40'
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {imagePreview ? (
                <img src={imagePreview} alt="Scene preview" className="h-10 w-10 rounded object-cover shrink-0" />
              ) : (
                <CameraIcon className="h-7 w-7 text-slate-400 shrink-0" />
              )}
              <div className="min-w-0">
                <label
                  htmlFor="file-upload"
                  className="cursor-pointer text-xs sm:text-sm font-medium text-cyan-300 hover:text-cyan-200 block"
                >
                  <span>{image ? image.name : t.form.attachPhoto}</span>
                  <input
                    id="file-upload"
                    name="file-upload"
                    type="file"
                    className="sr-only"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageChange}
                  />
                </label>
                <p className="text-[11px] text-slate-400">{t.form.photoHint}</p>
              </div>
            </div>
            {image && (
              <button
                type="button"
                onClick={() => {
                  setImage(null);
                  setImagePreview(null);
                  setImageError(null);
                }}
                className="text-xs text-red-400 hover:text-red-300 shrink-0"
              >
                {t.form.remove}
              </button>
            )}
          </div>
          {imageError && (
            <p className="mt-1.5 text-xs text-red-400" role="alert">
              {imageError}
            </p>
          )}
        </div>

        {/* Location Bar */}
        <div className="rounded-lg border border-slate-600 bg-slate-900/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={getLocation}
              disabled={isLocating}
              className="min-h-[38px] flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-700 hover:bg-slate-600 text-xs font-medium text-slate-100 disabled:opacity-50"
            >
              <MapPinIcon className="h-5 w-5 text-cyan-300" />
              <span>{isLocating ? t.form.locating : t.form.liveGps}</span>
            </button>
            <button
              type="button"
              onClick={handleUsePlantLocation}
              className="min-h-[38px] flex-1 px-3 py-1.5 rounded-md bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/50 text-xs font-medium text-cyan-200"
            >
              {t.form.usePlantB}
            </button>
            <button
              type="button"
              onClick={() => setShowManualLocation((prev) => !prev)}
              className="min-h-[38px] px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs text-slate-300"
            >
              {t.form.manual}
            </button>
          </div>
          {location && (
            <p className="text-xs text-emerald-300">
              {t.form.locationAcquired(location.latitude.toFixed(4), location.longitude.toFixed(4))}
            </p>
          )}
          {locationError && (
            <p className="text-xs text-red-400" role="alert">
              {t.form.locationErrorPrefix} {locationError}
            </p>
          )}
        </div>
      </div>

      {/* Manual Coordinate Entry Fallback */}
      {showManualLocation && (
        <div className="p-3 bg-slate-900/60 rounded-lg border border-slate-600 space-y-2.5">
          <p className="text-xs text-amber-300">{t.form.manualHint}</p>
          <div className="flex gap-3">
            <div className="flex-1">
              <label htmlFor="manual-lat" className="block text-xs text-slate-400 mb-1">
                {t.form.latitude}
              </label>
              <input
                id="manual-lat"
                type="number"
                step="any"
                placeholder="12.9716"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                className="w-full bg-slate-700 border border-slate-500 rounded-md px-3 py-1.5 text-sm text-slate-100"
              />
            </div>
            <div className="flex-1">
              <label htmlFor="manual-lng" className="block text-xs text-slate-400 mb-1">
                {t.form.longitude}
              </label>
              <input
                id="manual-lng"
                type="number"
                step="any"
                placeholder="77.5946"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                className="w-full bg-slate-700 border border-slate-500 rounded-md px-3 py-1.5 text-sm text-slate-100"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualLocationSubmit}
            className="w-full px-4 py-2 text-xs sm:text-sm font-medium rounded-md text-white bg-cyan-600 hover:bg-cyan-700 transition-colors"
          >
            {t.form.setLocationManually}
          </button>
        </div>
      )}

      {/* Primary Submit CTA */}
      <div className="pt-1">
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-[48px] w-full flex justify-center items-center py-3 px-4 rounded-lg shadow-sm text-base font-semibold text-white bg-cyan-600 hover:bg-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
        >
          {reportMode === 'near_miss' ? t.form.sendHazardReport : t.form.getHelpNow}
        </button>
        {!location && (
          <p className="text-center text-xs text-amber-300 mt-1.5">
            {t.form.locationRequiredHint}
          </p>
        )}
      </div>
    </form>
  );
};
