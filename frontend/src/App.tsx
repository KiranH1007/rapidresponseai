/**
 * Root Application Shell (Zero-Login Field Intake + EHS Control Room)
 *
 * Manages active workspace switching between the worker field intake/triage flow
 * and the site safety officer EHS Control Room console, syncing live session
 * incidents and follow-up chat logs.
 */
import React, { useState, useCallback } from 'react';
import type { Chat } from '@google/genai';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { Header, type WorkspaceTab } from './components/Header';
import { EmergencyForm, type EmergencySubmitOptions } from './components/EmergencyForm';
import { AnalysisDisplay } from './components/AnalysisDisplay';
import { EhsControlRoom } from './components/EhsControlRoom';
import { ProjectInfo } from './components/ProjectInfo';
import { EnterpriseShell } from './pages/EnterpriseShell';
import { startAnalysisChat } from './services/geminiService';
import type { AnalysisResult, Location, ChatMessage, IncidentRecord } from './types';

const SEEDED_SHIFT_INCIDENTS: IncidentRecord[] = [
  {
    id: 'INC-B204',
    createdAt: new Date(Date.now() - 45 * 60_000).toISOString(),
    description: 'Forklift aisle 3 near-miss with pedestrian pallet drop.',
    location: { latitude: 12.9716, longitude: 77.5946 },
    status: 'Resolved',
    chatHistory: [],
    result: {
      severity: 'Moderate',
      summary: 'Near-miss: Forklift pallet shifted in Aisle 3 without collision or injury.',
      actionList: [
        'Cordon Aisle 3 briefly and re-stack pallet load securely.',
        'Inspect forklift brake horn and floor mirror visibility.',
      ],
      doNotDo: ['Do NOT resume forklift traffic until spilled load is cleared.'],
      resourceType: 'Hospital',
      confidence: 'high',
      clarifyingQuestions: ['Has the aisle obstruction been cleared?'],
      hazardCategory: 'Machinery_Crush',
      reportMode: 'near_miss',
      sopReference: {
        code: 'SOP-MECH-07',
        title: 'Conveyor E-Stop & Entrapment Rescue (Apex Plant B)',
        directive: 'Engage nearest Red E-Stop, lock main drive breaker, and dispatch Plant Mechanical Rescue team.',
      },
      emergencyNumber: '112',
      nearbyResources: [],
      isFallback: false,
      latencyMs: 1420,
    },
  },
  {
    id: 'INC-B205',
    createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
    description: 'Minor coolant valve drip near Scrubber Bay #2.',
    location: { latitude: 12.9718, longitude: 77.5949 },
    status: 'Open',
    chatHistory: [],
    result: {
      severity: 'Moderate',
      summary: 'Minor valve seal drip detected at Scrubber Bay #2; area cordoned for maintenance LOTO.',
      actionList: [
        'Place spill tray under Valve V-14 and verify ventilation scrubber pressure.',
        'Notify Shift Supervisor and maintenance crew for gasket replacement.',
      ],
      doNotDo: ['Do NOT tighten pressurized flanges without PPE and supervisor sign-off.'],
      resourceType: 'Fire_Rescue',
      confidence: 'high',
      clarifyingQuestions: ['Are any fumes detectable outside the containment tray?'],
      hazardCategory: 'Chemical_Hazmat',
      reportMode: 'near_miss',
      sopReference: {
        code: 'SOP-CHEM-04',
        title: 'Chemical Spill & Scrubber Isolation (Apex Plant B)',
        directive: 'Evacuate upwind to Assembly Point B, trigger Scrub-Line Isolation, and log SDS exposure within 15 min.',
      },
      emergencyNumber: '112',
      nearbyResources: [],
      isFallback: false,
      latencyMs: 1680,
    },
  },
];

const AppContent: React.FC = () => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('field');
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isChatLoading, setIsChatLoading] = useState<boolean>(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>(SEEDED_SHIFT_INCIDENTS);
  const [enterpriseMode, setEnterpriseMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatSession, setChatSession] = useState<Chat | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [submittedLocation, setSubmittedLocation] = useState<Location | null>(null);

  const handleFormSubmit = useCallback(
    async (
      description: string,
      image: File | null,
      location: Location | null,
      options: EmergencySubmitOptions = {}
    ) => {
      if ((!description && !options.audio) || !location) {
        setError('Incident description or voice clip and location are required to proceed.');
        return;
      }
      setIsLoading(true);
      setError(null);
      setAnalysis(null);
      setActiveIncidentId(null);
      setChatSession(null);
      setChatHistory([]);
      setSubmittedLocation(location);

      try {
        const { analysis: result, chat, initialHistory } = await startAnalysisChat(
          description,
          image,
          location,
          options
        );
        const newId = `INC-${Math.floor(300 + Math.random() * 699)}`;
        const newRecord: IncidentRecord = {
          id: newId,
          createdAt: new Date().toISOString(),
          description: description || result.transcript || 'Voice incident report',
          location,
          result,
          status: result.severity === 'Critical' ? 'Dispatched' : 'Open',
          chatHistory: initialHistory,
        };
        setAnalysis(result);
        setActiveIncidentId(newId);
        setIncidents((prev) => [newRecord, ...prev]);
        setChatSession(chat);
        setChatHistory(initialHistory);
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : 'An unknown error occurred during analysis.');
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const handleReset = useCallback(() => {
    setAnalysis(null);
    setActiveIncidentId(null);
    setError(null);
    setIsLoading(false);
    setChatSession(null);
    setChatHistory([]);
    setSubmittedLocation(null);
    setActiveTab('field');
  }, []);

  const handleUpdateIncidentStatus = useCallback((id: string, status: IncidentRecord['status']) => {
    setIncidents((prev) => prev.map((item) => (item.id === id ? { ...item, status } : item)));
  }, []);

  const handleSendMessage = useCallback(
    async (message: string) => {
      if (!chatSession || isChatLoading) return;

      const userMessage: ChatMessage = { role: 'user', text: message };
      const modelPlaceholder: ChatMessage = { role: 'model', text: '' };
      setChatHistory((prev) => [...prev, userMessage, modelPlaceholder]);
      setIsChatLoading(true);

      try {
        const responseStream = await chatSession.sendMessageStream({ message });

        let fullResponseText = '';
        for await (const chunk of responseStream) {
          fullResponseText += chunk.text;
          setChatHistory((prev) => {
            const newHistory = [...prev];
            if (newHistory.length > 0) {
              newHistory[newHistory.length - 1].text = fullResponseText;
            }
            return newHistory;
          });
        }
        if (activeIncidentId) {
          setIncidents((prev) =>
            prev.map((item) =>
              item.id === activeIncidentId
                ? {
                    ...item,
                    chatHistory: [
                      ...item.chatHistory,
                      userMessage,
                      { role: 'model', text: fullResponseText },
                    ],
                  }
                : item
            )
          );
        }
      } catch (err) {
        console.error('Failed to send chat message:', err);
        const errorMessage =
          err instanceof Error && err.message && err.message !== 'Chat request failed'
            ? err.message
            : 'Sorry, I encountered an error. Please try again.';
        setChatHistory((prev) => {
          const newHistory = [...prev];
          if (newHistory.length > 0) {
            newHistory[newHistory.length - 1].text = errorMessage;
          }
          return newHistory;
        });
      } finally {
        setIsChatLoading(false);
      }
    },
    [chatSession, isChatLoading, activeIncidentId]
  );

  const openIncidentCount = incidents.filter((item) => item.status !== 'Resolved').length;

  const renderFieldContent = () => {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center justify-center text-center p-8 flex-grow">
          <div className="animate-spin rounded-full h-14 w-14 border-b-2 border-cyan-400 mb-4" />
          <h2 className="text-xl font-semibold text-cyan-300">{t.app.analyzingTitle}</h2>
          <p className="mt-2 text-sm text-slate-400">
            {t.app.analyzingSubtitle}
          </p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center text-center p-8 flex-grow">
          <h2 className="text-xl font-semibold text-red-400">{t.app.analysisFailed}</h2>
          <p className="mt-2 text-sm text-slate-300">{error}</p>
          <button
            type="button"
            onClick={handleReset}
            className="mt-6 px-6 py-2 bg-cyan-600 text-white font-semibold rounded-lg hover:bg-cyan-700 transition-colors"
          >
            {t.app.tryAgain}
          </button>
        </div>
      );
    }

    if (analysis) {
      return (
        <AnalysisDisplay
          result={analysis}
          location={submittedLocation}
          onReset={handleReset}
          onOpenConsole={() => setActiveTab('console')}
          chatHistory={chatHistory}
          onSendMessage={handleSendMessage}
          isChatLoading={isChatLoading}
        />
      );
    }

    return <EmergencyForm onSubmit={handleFormSubmit} />;
  };

  if (enterpriseMode) {
    return (
      <div className="min-h-screen bg-slate-950 font-sans text-slate-100">
        <div className="bg-slate-900 border-b border-slate-800 px-4 py-1.5 flex items-center justify-between text-xs text-slate-300">
          <span>{t.app.enterpriseBar}</span>
          <button
            type="button"
            onClick={() => setEnterpriseMode(false)}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-200 hover:text-white transition-colors"
          >
            {t.app.backToKiosk}
          </button>
        </div>
        <EnterpriseShell
          incidents={incidents}
          onUpdateIncidentStatus={handleUpdateIncidentStatus}
          onWorkerIncidentSubmit={(description, image, location, options) => {
            void handleFormSubmit(description, image, location, options);
            setEnterpriseMode(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 font-sans text-slate-100">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        openIncidentCount={openIncidentCount}
        onOpenEnterprise={() => setEnterpriseMode(true)}
        onToggleHelp={() => setShowHelp((prev) => !prev)}
      />

      <main className="max-w-5xl mx-auto p-3 sm:p-6">
        {showHelp && (
          <div className="mb-4 rounded-xl bg-slate-800 border border-slate-700 p-4 relative">
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="absolute top-3 right-3 text-xs px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200"
            >
              {t.app.close}
            </button>
            <ProjectInfo />
          </div>
        )}

        <div className="bg-slate-800/90 border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden min-h-[560px] flex flex-col">
          {activeTab === 'console' ? (
            <EhsControlRoom
              incidents={incidents}
              onUpdateStatus={handleUpdateIncidentStatus}
              onNewFieldReport={handleReset}
            />
          ) : (
            renderFieldContent()
          )}
        </div>
      </main>
    </div>
  );
};

const App: React.FC = () => (
  <LanguageProvider>
    <AppContent />
  </LanguageProvider>
);

export default App;
