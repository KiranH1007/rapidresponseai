import React, { useState, useCallback, ChangeEvent, useRef, useEffect } from 'react';
import type { Location } from '../types';
import { CameraIcon } from './icons/CameraIcon';
import { MapPinIcon } from './icons/MapPinIcon';
import { MicrophoneIcon } from './icons/MicrophoneIcon';

interface EmergencyFormProps {
  onSubmit: (description: string, image: File | null, location: Location | null) => void;
}

interface QuickScenario {
  id: string;
  label: string;
  template: string;
}

/**
 * Pre-filled quick-select emergency tags so stressed users can populate
 * an accurate triage report in a single tap.
 */
export const QUICK_SCENARIOS: QuickScenario[] = [
  {
    id: 'accident',
    label: 'Road Accident',
    template: 'Vehicle collision on the road. At least one person may be injured and needs urgent assessment.',
  },
  {
    id: 'cardiac',
    label: 'Cardiac / Unconscious',
    template: 'Person collapsed, unresponsive or experiencing severe chest pain and breathing difficulty.',
  },
  {
    id: 'fire',
    label: 'Fire / Smoke',
    template: 'Active fire or heavy smoke inside or near a building with people potentially nearby.',
  },
  {
    id: 'bleeding',
    label: 'Heavy Bleeding',
    template: 'Severe bleeding from an injury requiring immediate stabilization and emergency care.',
  },
  {
    id: 'security',
    label: 'Security Threat',
    template: 'Active safety or security threat nearby requiring urgent police or emergency assistance.',
  },
  {
    id: 'injury',
    label: 'Fall / Fracture',
    template: 'Person fell and has suspected fracture, burn, or acute pain unable to move safely.',
  },
];

/**
 * Industrial and worksite EHS hazard presets mapped to deterministic
 * critical escalation categories (`Chemical_Hazmat`, `Electrical`, `Machinery_Crush`).
 */
export const EHS_HAZARD_PRESETS: QuickScenario[] = [
  {
    id: 'ehs-chemical',
    label: 'Chemical Spill / Gas',
    template:
      'Chemical spill or toxic gas leak detected on site. Nearby workers may have fume or splash exposure.',
  },
  {
    id: 'ehs-electrical',
    label: 'Electrical / Arc Flash',
    template:
      'High-voltage electric shock or arc flash incident near equipment. Power may still be live.',
  },
  {
    id: 'ehs-machinery',
    label: 'Machinery Entrapment',
    template:
      'Worker trapped or crushed by industrial machinery or forklift. Emergency stop and urgent rescue needed.',
  },
];

const DEMO_LOCATION: Location = { latitude: 12.9716, longitude: 77.5946 };

// Check for SpeechRecognition API
const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
const recognition = SpeechRecognition ? new SpeechRecognition() : null;

if (recognition) {
  recognition.continuous = true;
  recognition.interimResults = true;
}

/**
 * Mobile-responsive emergency report intake form supporting 1-tap quick scenarios,
 * voice dictation, drag-and-drop image upload, GPS, Demo GPS, and manual coordinates.
 *
 * Args:
 *     props (EmergencyFormProps): Submission callback invoked when description and location are valid.
 *
 * Returns:
 *     React.ReactElement: Accessible emergency intake form.
 */
export const EmergencyForm: React.FC<EmergencyFormProps> = ({ onSubmit }) => {
  const [description, setDescription] = useState<string>('');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showManualLocation, setShowManualLocation] = useState<boolean>(false);
  const [manualLat, setManualLat] = useState<string>('');
  const [manualLng, setManualLng] = useState<string>('');
  const recognitionRef = useRef(recognition);

  useEffect(() => {
    const rec = recognitionRef.current;
    if (!rec) return;

    rec.onresult = (event: any) => {
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        }
      }
      setDescription(prev => prev + finalTranscript);
    };

    rec.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
    };

    rec.onend = () => {
      setIsListening(false);
    };
  }, []);

  const toggleListen = () => {
    if (isListening) {
      recognitionRef.current?.stop();
    } else {
      recognitionRef.current?.start();
    }
    setIsListening(!isListening);
  };

  const handleSelectScenario = (scenario: QuickScenario) => {
    setSelectedScenarioId(scenario.id);
    setDescription(scenario.template);
  };

  const processImageFile = (file: File) => {
    setImageError(null);
    // FR-101: Only accept JPEG, PNG, WebP
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setImageError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setImageError('Image must be under 50 MB.');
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

  const handleRemoveImage = () => {
    setImage(null);
    setImagePreview(null);
    setImageError(null);
  };

  // FR-106: Actual drag-and-drop support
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
      setLocationError('Geolocation is not supported in this browser.');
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
        // FR-105: Show manual fallback when geolocation is denied
        setShowManualLocation(true);
      }
    );
  }, []);

  const handleUseDemoLocation = () => {
    setLocation(DEMO_LOCATION);
    setLocationError(null);
    setShowManualLocation(false);
  };

  const handleManualLocationSubmit = () => {
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setLocationError('Please enter valid coordinates (Lat: -90 to 90, Lng: -180 to 180)');
      return;
    }
    setLocation({ latitude: lat, longitude: lng });
    setLocationError(null);
  };

  const trimmedLength = description.trim().length;
  const canSubmit = trimmedLength >= 10 && Boolean(location);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(description.trim(), image, location);
  };

  return (
    <form onSubmit={handleSubmit} className="p-4 sm:p-6 md:p-8 space-y-6">
      <div className="text-center">
        <h2 className="text-2xl sm:text-3xl font-bold text-white">Emergency Report</h2>
        <p className="mt-1 sm:mt-2 text-sm sm:text-base text-slate-400">
          Pick a quick scenario or describe what happened.
        </p>
      </div>

      {/* Quick-Select Scenario Tags & EHS Hazard Presets for <2-tap reporting */}
      {[
        { title: 'Quick-select scenario (1 tap)', items: QUICK_SCENARIOS, cols: 'grid-cols-2 sm:grid-cols-3' },
        { title: 'Worksite / EHS hazard presets (1 tap)', items: EHS_HAZARD_PRESETS, cols: 'grid-cols-1 sm:grid-cols-3' },
      ].map((group) => (
        <div key={group.title}>
          <span className="block text-sm font-medium text-slate-300 mb-2">
            {group.title}
          </span>
          <div className={`grid ${group.cols} gap-2`}>
            {group.items.map((scenario) => {
              const isSelected = selectedScenarioId === scenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectScenario(scenario)}
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border text-left transition-colors ${
                    isSelected
                      ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                      : 'bg-slate-700/70 border-slate-600 text-slate-200 hover:bg-slate-700 hover:border-cyan-500/60'
                  }`}
                >
                  {scenario.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="relative">
        <label htmlFor="description" className="block text-sm font-medium text-slate-300 mb-2">
          1. Describe the incident
        </label>
        <textarea
          id="description"
          rows={4}
          className="w-full bg-slate-700 border border-slate-600 rounded-md p-3 text-slate-200 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 transition-colors pr-10"
          placeholder="e.g., 'Car accident on the highway, one person seems injured and is not moving. The car is smoking.'"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (selectedScenarioId) setSelectedScenarioId(null);
          }}
          required
        ></textarea>
        {description.length > 0 && trimmedLength < 10 && (
          <p className="mt-1 text-xs text-amber-400" role="alert">
            Please enter at least 10 characters ({10 - trimmedLength} more needed).
          </p>
        )}
        {recognition && (
          <button
            type="button"
            onClick={toggleListen}
            className={`absolute top-10 right-2 p-1 rounded-full transition-colors ${isListening ? 'text-red-500 animate-pulse' : 'text-slate-400 hover:text-cyan-300'}`}
            aria-label={isListening ? 'Stop listening' : 'Start listening'}
          >
            <MicrophoneIcon className="h-6 w-6" />
          </button>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          2. Upload a photo (optional)
        </label>
        <div
          className={`mt-1 flex justify-center px-6 pt-5 pb-6 border-2 border-dashed rounded-md transition-colors ${
            isDragging ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-600'
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="space-y-2 text-center">
            {imagePreview ? (
              <div className="space-y-2">
                <img src={imagePreview} alt="Scene preview" className="mx-auto h-32 w-auto rounded-md object-cover" />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="text-xs text-red-400 hover:text-red-300 underline"
                >
                  Remove photo
                </button>
              </div>
            ) : (
              <CameraIcon className="mx-auto h-10 w-10 text-slate-500" />
            )}
            <div className="flex justify-center text-sm text-slate-400">
              <label htmlFor="file-upload" className="relative cursor-pointer bg-slate-800 px-2 rounded-md font-medium text-cyan-400 hover:text-cyan-300 focus-within:outline-none focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-offset-slate-800 focus-within:ring-cyan-500">
                <span>Upload a file</span>
                <input id="file-upload" name="file-upload" type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={handleImageChange} />
              </label>
              <p className="pl-1">or drag and drop</p>
            </div>
            <p className="text-xs text-slate-500">JPEG, PNG, WebP up to 50MB</p>
          </div>
        </div>
        {imageError && (
          <p className="mt-2 text-sm text-red-400" role="alert">
            {imageError}
          </p>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-2">
          3. Share location
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={getLocation}
            disabled={isLocating}
            className="min-h-[44px] w-full flex items-center justify-center px-4 py-3 border border-slate-600 text-sm font-medium rounded-md text-slate-200 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-wait transition-colors"
          >
            <MapPinIcon className="h-5 w-5 mr-2" />
            {isLocating ? 'Fetching Location...' : 'Get Current Location'}
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleUseDemoLocation}
              className="min-h-[44px] flex-1 px-3 py-2 border border-slate-600 text-xs sm:text-sm font-medium rounded-md text-cyan-300 bg-slate-700/60 hover:bg-slate-700 transition-colors"
            >
              Use Demo GPS
            </button>
            <button
              type="button"
              onClick={() => setShowManualLocation((prev) => !prev)}
              className="min-h-[44px] px-3 py-2 border border-slate-600 text-xs sm:text-sm font-medium rounded-md text-slate-300 bg-slate-700/60 hover:bg-slate-700 transition-colors"
            >
              Manual
            </button>
          </div>
        </div>
        {location && (
          <p className="mt-2 text-sm text-green-400">
            Location Acquired: {location.latitude.toFixed(4)}, {location.longitude.toFixed(4)}
          </p>
        )}
        {locationError && (
          <p className="mt-2 text-sm text-red-400" role="alert">
            Location Error: {locationError}
          </p>
        )}
        {/* FR-105: Manual coordinate entry fallback */}
        {showManualLocation && (
          <div className="mt-3 p-3 bg-slate-700/50 rounded-md border border-slate-600 space-y-3">
            <p className="text-xs text-yellow-400">Enter coordinates manually:</p>
            <div className="flex gap-3">
              <div className="flex-1">
                <label htmlFor="manual-lat" className="block text-xs text-slate-400 mb-1">Latitude</label>
                <input
                  id="manual-lat"
                  type="number"
                  step="any"
                  placeholder="e.g., 12.9716"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  className="w-full bg-slate-600 border border-slate-500 rounded-md px-3 py-2 text-sm text-slate-200 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
                />
              </div>
              <div className="flex-1">
                <label htmlFor="manual-lng" className="block text-xs text-slate-400 mb-1">Longitude</label>
                <input
                  id="manual-lng"
                  type="number"
                  step="any"
                  placeholder="e.g., 77.5946"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  className="w-full bg-slate-600 border border-slate-500 rounded-md px-3 py-2 text-sm text-slate-200 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualLocationSubmit}
              className="w-full px-4 py-2 text-sm font-medium rounded-md text-white bg-cyan-600 hover:bg-cyan-700 transition-colors"
            >
              Set Location Manually
            </button>
          </div>
        )}
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-[48px] w-full flex justify-center items-center py-3 px-4 border border-transparent rounded-md shadow-sm text-lg font-semibold text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-slate-800 focus:ring-red-500 disabled:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
        >
          Analyze Situation
        </button>
        {!location && (
          <p className="text-center text-xs text-yellow-400 mt-2">
            Select GPS, Demo GPS, or manual coordinates to proceed.
          </p>
        )}
      </div>
    </form>
  );
};
