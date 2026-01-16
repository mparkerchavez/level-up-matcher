// @ts-nocheck
import React, { useState, useEffect } from 'react';
import { 
  Search, MapPin, User, Heart, Star, CheckCircle, 
  XCircle, AlertTriangle, ArrowRight, Download, 
  Filter, Sparkles, BookOpen, Monitor, Music, 
  Briefcase, Smile, FileText, BrainCircuit, Circle, Loader2
} from 'lucide-react';
import { PROGRAM_DATABASE } from "./data";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// --- PHASE PROGRESS TYPES AND MAPPING ---

interface PhaseProgress {
  phase: string;
  displayName: string;
  status: 'in-progress' | 'complete';
  messages: string[];
  currentCount?: number;
  totalCount?: number;
}

const phaseDisplayNames: Record<string, string> = {
  'profile-analysis': 'Profile Analysis',
  'query-generation': 'Building Search Strategy',
  'google-search': 'Searching the Web',
  'coarse-filter': 'Filtering Results',
  'site-search': 'Finding Program Pages',
  'firecrawl': 'Reading Websites',
  'deep-inspection': 'Evaluating Programs',
  'deep-inspection-item': 'Evaluating Programs',
  'quality-gate': 'Quality Check',
  'final-ranking': 'Organizing Results'
};

// --- SIMPLIFIED PROGRESS DISPLAY COMPONENT ---

function ProgressDisplay({ 
  phaseProgress 
}: { 
  phaseProgress: PhaseProgress[]
}) {
  return (
    <div className="w-full max-w-2xl space-y-4 px-5">
      {phaseProgress.map((phase) => {
        const isCurrentPhase = phase.status === 'in-progress';
        const isComplete = phase.status === 'complete';
        
        // Show only the latest message (especially important for deep-inspection)
        const displayMessage = phase.messages[phase.messages.length - 1];

        return (
          <div 
            key={phase.phase} 
            className={`border-l-[3px] pl-4 ${isComplete ? 'border-emerald-500' : 'border-primary'}`}
            data-testid={`phase-group-${phase.phase}`}
          >
            <div 
              className="flex items-center gap-2"
              data-testid={`phase-header-${phase.phase}`}
            >
              {isComplete ? (
                <CheckCircle size={16} className="text-emerald-500 shrink-0" />
              ) : (
                <Circle size={16} className="text-primary shrink-0" />
              )}
              
              <span className={`font-semibold ${isComplete ? 'text-sm text-slate-500' : 'text-base text-slate-900'}`}>
                {phase.displayName}
                {phase.currentCount !== undefined && phase.totalCount !== undefined && (
                  <span className="ml-1 font-normal text-muted-foreground">
                    ({phase.currentCount}/{phase.totalCount})
                  </span>
                )}
              </span>
            </div>

            <div className="mt-1 pl-6">
              <div 
                className={`leading-relaxed ${isCurrentPhase ? 'text-base text-slate-700 animate-fadeIn' : 'text-sm text-slate-500'}`}
                data-testid={`phase-message-${phase.phase}`}
              >
                {displayMessage}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// --- HELPER FUNCTIONS ---

const getZoneFromZip = (zip) => {
  const z = parseInt(zip);
  if (!z) return "Unknown";
  if (z >= 91300 && z <= 91699) return "SF Valley"; 
  if (z >= 93500 && z <= 93599) return "Antelope Valley"; 
  if (z >= 90000 && z <= 90099) return "Metro LA"; 
  if (z >= 90200 && z <= 90299) return "South Bay/Gateway"; 
  if (z >= 90700 && z <= 90899) return "Gateway Cities"; 
  if (z >= 91700 && z <= 91899) return "San Gabriel Valley"; 
  if (z >= 92300 && z <= 92899) return "Riverside"; 
  return "Unknown";
};

const callGeminiAPI = async (userBio) => {
  try {
    const response = await fetch('/api/analyze-bio', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ bio: userBio })
    });

    if (!response.ok) {
      throw new Error(`API request failed: ${response.status}`);
    }

    const data = await response.json();
    return {
      interests: Array.isArray(data.interests) ? data.interests : [],
      vibe: typeof data.vibe === 'string' ? data.vibe : "Neutral"
    };
  } catch (error) {
    console.error("Error calling Gemini API:", error);
    return { interests: [], vibe: "Neutral" };
  }
};

const callSearchAPI = async (query, interests, location) => {
  try {
    const response = await fetch('/api/search-programs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, interests, location })
    });

    if (!response.ok) {
      throw new Error(`Search API request failed: ${response.status}`);
    }

    const data = await response.json();
    return data.results || [];
  } catch (error) {
    console.error("Error calling Search API:", error);
    return [];
  }
};

// 2. UPDATED MATCHING ALGORITHM (Hybrid Vetting)
// Scores programs using Structured Data (Hard Filters) + AI Analysis (Soft Filters)
const calculateMatchScore = (profile, program, aiAnalysis) => {
  let score = 0;
  let reasons = [];

  // A. Location Filter (Hard Filter via Zip)
  const userZone = getZoneFromZip(profile.zip);
  const isLocal = program.zone === userZone || program.zone === "Countywide" || program.zone === "Virtual";
  
  if (!isLocal && program.zone !== "Virtual") {
    // In LA, if it's not in your zone or countywide, it's virtually inaccessible.
    return { score: 0, reasons: ["Too far"] }; 
  }
  if (program.zone === userZone) {
    score += 40;
    reasons.push("📍 Local Program");
  } else if (program.zone === "Countywide") {
    score += 20; 
    reasons.push("📍 Serves your area");
  }

  // B. Interest Matching (Using AI Extracted Concepts)
  // We match against the 'Latent Interests' the AI found in the Bio text.
  const aiInterests = aiAnalysis?.interests || [];
  let interestMatch = false;
  
  program.tags.forEach(tag => {
    aiInterests.forEach(aiInt => {
      // Semantic check: does the AI interest match the Program tag?
      if (tag.toLowerCase().includes(aiInt.toLowerCase()) || aiInt.toLowerCase().includes(tag.toLowerCase())) {
        interestMatch = true;
      }
    });
  });

  if (interestMatch) {
    score += 35;
    reasons.push(`🎯 Matches interest: ${program.category}`);
  }

  // C. Vibe Check (AI Extracted Personality)
  if (aiAnalysis?.vibe) {
    const pVibe = aiAnalysis.vibe.toLowerCase();
    
    // Logic for "Quiet/Independent" vs "Social/Team"
    if (pVibe.includes('shy') || pVibe.includes('quiet') || pVibe.includes('independent')) {
      if (program.tags.includes('Independent') || program.tags.includes('Quiet') || program.tags.includes('Small Group')) {
        score += 15;
        reasons.push("✨ Good fit for Independent personality");
      }
      if (program.tags.includes('Team') || program.tags.includes('Performance')) {
        score -= 5; // Slight penalty but not disqualifying
      }
    }
    // Logic for "Active/Hands-on"
    if (pVibe.includes('hands-on') || pVibe.includes('active') || pVibe.includes('energetic')) {
      if (program.tags.includes('Active') || program.tags.includes('Outdoor') || program.tags.includes('Sports')) {
        score += 15;
        reasons.push("✨ Good fit for Active personality");
      }
    }
  }

  // D. Frictionless/Equity Check (Hard & Soft Filters)
  if (program.isFree) {
    score += 25; 
    reasons.push("💎 Completely Free");
  } else if (program.hasScholarship) {
    score += 5; 
    reasons.push("💰 Scholarship Available");
  } else {
    score -= 20; // High friction
  }

  // E. Identity/Foster Specific
  if (program.tags.includes("Foster Youth")) {
    score += 20;
    reasons.push("❤️ Specialized for Foster Youth");
  }
  
  if (profile.ethnicity && program.tags.some(t => profile.ethnicity.includes(t))) {
    score += 15;
    reasons.push(`🌍 Cultural Match`);
  }

  // F. Age Check (Hard Filter)
  if (profile.age < program.ages[0] || profile.age > program.ages[1]) {
    return { score: 0, reasons: ["Age mismatch"] };
  }

  // G. School Restriction Filter (Hard Filter)
  // Automatically filters out school-based programs unless explicitly requested (feature toggle hidden for simplicity in this flow)
  if (program.isSchoolRestricted) {
    return { score: 0, reasons: ["School Restricted"] };
  }

  return { score, reasons };
};


// --- COMPONENTS ---

const WebResultCard = ({ result }) => {
  return (
    <div className="p-4 rounded-lg shadow-sm border border-slate-100 mb-4 hover:shadow-md transition-shadow bg-white dark:bg-slate-800">
      <div className="flex justify-between items-start gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">
              WEB RESULT
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {result.displayLink}
            </span>
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 line-clamp-2">{result.title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 line-clamp-3">{result.description}</p>
        </div>
        <Search size={20} className="text-amber-500 shrink-0" />
      </div>

      <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-600 flex justify-end">
        <a 
          href={result.link} 
          target="_blank" 
          rel="noopener noreferrer"
          className="text-sm font-semibold text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 flex items-center gap-1"
          data-testid={`link-web-result-${result.id}`}
        >
          Visit Website <ArrowRight size={14} />
        </a>
      </div>
    </div>
  );
};

const ResultsCard = ({ program, tier }) => {
  const tierColors = {
    1: "border-l-4 border-emerald-500 bg-emerald-50/50",
    2: "border-l-4 border-blue-500 bg-blue-50/50",
    3: "border-l-4 border-slate-300 bg-white"
  };

  const badgeColor = {
    1: "bg-emerald-100 text-emerald-800",
    2: "bg-blue-100 text-blue-800",
    3: "bg-slate-100 text-slate-800"
  };

  // Support both old local database format and new backend format
  const name = program.programName || program.name;
  const location = program.location || program.zone;
  const score = program.matchScore || program.score || 0;
  const reasons = program.matchReasons || program.reasons || [];
  const organization = program.organization || '';
  const eligibility = program.eligibility || '';

  return (
    <div 
      className={`p-4 rounded-lg shadow-sm border border-slate-100 mb-4 hover:shadow-md transition-shadow ${tierColors[tier]}`}
      data-testid={`card-program-${program.id}`}
    >
      <div className="flex justify-between items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${badgeColor[tier]}`}>
              {tier === 1 ? "PERFECT MATCH" : tier === 2 ? "GREAT OPTION" : "COMMUNITY"}
            </span>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <MapPin size={12} /> {location}
            </span>
            {score > 0 && (
              <span className="text-xs text-slate-400">
                Score: {score}
              </span>
            )}
          </div>
          <h3 className="text-lg font-bold text-slate-900">{name}</h3>
          {organization && (
            <p className="text-xs text-slate-500 font-medium">{organization}</p>
          )}
          <p className="text-sm text-slate-600 mt-1">{program.description}</p>
        </div>
        {(program.isFree || reasons.some(r => r.toLowerCase().includes('free'))) && (
          <div className="flex flex-col items-end shrink-0">
             <span className="text-xs font-semibold text-emerald-600 bg-white border border-emerald-200 px-2 py-1 rounded-full flex items-center gap-1">
               <Sparkles size={12} /> Free
             </span>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {reasons.map((reason, i) => (
          <span key={i} className="text-xs bg-white border border-slate-200 text-slate-600 px-2 py-1 rounded-md flex items-center gap-1">
            <CheckCircle size={10} className="text-emerald-500" /> {reason}
          </span>
        ))}
      </div>

      <div className="mt-4 pt-3 border-t border-slate-200 flex justify-between items-center gap-2 flex-wrap">
        <div className="text-xs text-slate-500">
          {eligibility && <span>Eligibility: {eligibility}</span>}
          {program.ages && <span> • Ages: {program.ages[0]}-{program.ages[1]}</span>}
          {program.category && <span> • {program.category}</span>}
        </div>
        <div className="flex items-center gap-3">
          <a 
            href={program.sourceUrl || program.link} 
            target="_blank" 
            rel="noopener noreferrer"
            className="text-sm font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1"
            data-testid={`link-learn-more-${program.id}`}
          >
            Learn More <ArrowRight size={14} />
          </a>
          {program.signupUrl && program.signupUrl !== program.sourceUrl && (
            <a 
              href={program.signupUrl} 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-md flex items-center gap-1"
              data-testid={`link-apply-${program.id}`}
            >
              {program.signupMethod === 'online-form' ? 'Apply Now' :
               program.signupMethod === 'email' ? 'Email Program' :
               program.signupMethod === 'phone' ? 'Call to Apply' :
               program.signupMethod === 'contact-required' ? 'Contact Program' :
               'Apply Now'}
            </a>
          )}
        </div>
      </div>
    </div>
  );
};

function LevelUpMatcher() {
  const [step, setStep] = useState('intake'); 
  const [profile, setProfile] = useState({
    age: '',
    zip: '',
    ethnicity: '',
    gender: '',
    bio: '' // Unified unstructured input
  });
  const [aiAnalysis, setAiAnalysis] = useState(null); 
  const [matches, setMatches] = useState([]);
  const [webResults, setWebResults] = useState([]);
  const [searchLogs, setSearchLogs] = useState([]);
  const [phaseProgress, setPhaseProgress] = useState<PhaseProgress[]>([]);

  // --- MAIN SEARCH FUNCTION ---
  // Sends profile to backend /api/match-v2 endpoint for full multi-phase AI-powered matching
  const [isLoading, setIsLoading] = useState(false);
  const [fallbackResources, setFallbackResources] = useState([]);
  const [loadedSessionId, setLoadedSessionId] = useState<string | null>(null);

  // Check for ?session=ID or ?debug-progress=ID in URL
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const sessionId = urlParams.get('session');
    const debugProgressId = urlParams.get('debug-progress');
    
    if (debugProgressId) {
      loadDebugProgress(debugProgressId);
    } else if (sessionId) {
      loadPastSession(sessionId);
    }
  }, []);

  // Load phase progress for debugging the progress UI
  const loadDebugProgress = async (sessionId: string) => {
    setStep('searching');
    setIsLoading(false); // Not loading, just displaying
    setLoadedSessionId(sessionId);
    setPhaseProgress([]);

    try {
      const response = await fetch(`/api/search-sessions/${sessionId}/progress`);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Failed to load session: ${response.status}`);
      }

      const data = await response.json();
      
      // Set the phases from the database
      setPhaseProgress(data.phases || []);
      setSearchLogs([`Loaded progress for session ${sessionId}`]);
    } catch (error) {
      console.error("Error loading debug progress:", error);
      setSearchLogs([`Error: ${error.message}`]);
      setPhaseProgress([{
        phase: 'error',
        displayName: 'Error Loading Session',
        status: 'complete' as const,
        messages: [error.message || 'Failed to load session progress'],
        summary: error.message || 'Failed to load session progress'
      }]);
    }
  };

  const loadPastSession = async (sessionId: string) => {
    setStep('searching');
    setIsLoading(true);
    setSearchLogs(['Loading saved search results...']);
    setLoadedSessionId(sessionId);

    try {
      const response = await fetch(`/api/search-sessions/${sessionId}/results`);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Failed to load session: ${response.status}`);
      }

      const data = await response.json();
      
      // Map response to state (same as runHybridSearch)
      const profileAnalysis = data.profileAnalysis || {};
      setAiAnalysis({
        interests: profileAnalysis.interests || [],
        vibe: profileAnalysis.vibe || "Neutral",
        goals: profileAnalysis.goals || [],
        formatPreference: profileAnalysis.formatPreference || "any",
        profileCompleteness: profileAnalysis.profileCompleteness || "sparse"
      });
      
      // Flatten tiered results into matches array for display
      const results = data.results || {};
      const allMatches = [
        ...(results.bestBets || []).map(p => ({ ...p, tier: 'best-bet' })),
        ...(results.goodOptions || []).map(p => ({ ...p, tier: 'good-option' })),
        ...(results.worthExploring || []).map(p => ({ ...p, tier: 'worth-exploring' }))
      ];
      setMatches(allMatches);
      
      setFallbackResources([]);
      setWebResults([]);
      
      const counts = results.counts || {};
      setSearchLogs([
        `Loaded saved search session`,
        `AI identified interests: ${profileAnalysis.interests?.join(', ') || 'General'}`,
        `Found ${counts.bestBets || 0} Best Bets`,
        `Found ${counts.goodOptions || 0} Good Options`,
        `Found ${counts.worthExploring || 0} Worth Exploring`,
        `Total: ${counts.total || allMatches.length} vetted programs`
      ]);
      
      setStep('results');
    } catch (error) {
      console.error("Error loading past session:", error);
      setSearchLogs(prev => [...prev, `Error: ${error.message}`, "Returning to search form..."]);
      setLoadedSessionId(null);
      setStep('intake');
    } finally {
      setIsLoading(false);
    }
  };
  
  const runHybridSearch = async () => {
    setStep('searching');
    setIsLoading(true);
    setSearchLogs([]);
    setPhaseProgress([]);

    const abortController = new AbortController();

    try {
      const response = await fetch('/api/match-v2/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          age: Number(profile.age),
          zip: profile.zip,
          ethnicity: profile.ethnicity || 'Not specified',
          gender: profile.gender || 'Not specified',
          bio: profile.bio
        }),
        signal: abortController.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `API request failed: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No response body');
      }

      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Parse SSE events from buffer
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const jsonStr = line.slice(6); // Remove 'data: ' prefix

            try {
              const event = JSON.parse(jsonStr);

              if (event.phase === 'complete') {
                // Search finished - mark all phases as complete, then set results and transition
                setPhaseProgress(prev => prev.map(p => ({
                  ...p,
                  status: 'complete' as const
                })));
                
                // Backend sends: { phase: "complete", results: { profileAnalysis, results: { bestBets, ... }, ... } }
                const data = event.results || {};
                const profileAnalysis = data.profileAnalysis || {};
                
                setAiAnalysis({
                  interests: profileAnalysis.interests || [],
                  vibe: profileAnalysis.vibe || "Neutral",
                  goals: profileAnalysis.goals || [],
                  formatPreference: profileAnalysis.formatPreference || "any",
                  profileCompleteness: profileAnalysis.profileCompleteness || "sparse"
                });

                // Flatten tiered results into matches array for display
                // data.results contains { bestBets, goodOptions, worthExploring, counts }
                const results = data.results || {};
                
                const allMatches = [
                  ...(results.bestBets || []).map(p => ({ ...p, tier: 'best-bet' })),
                  ...(results.goodOptions || []).map(p => ({ ...p, tier: 'good-option' })),
                  ...(results.worthExploring || []).map(p => ({ ...p, tier: 'worth-exploring' }))
                ];
                setMatches(allMatches);

                // Store fallback resources
                setFallbackResources(data.fallbackResources || []);
                setWebResults([]); // Clear old web results

                const counts = results.counts || {};
                setSearchLogs(prev => [
                  ...prev,
                  `Found ${counts.bestBets || 0} Best Bets`,
                  `Found ${counts.goodOptions || 0} Good Options`,
                  `Found ${counts.worthExploring || 0} Worth Exploring`,
                  `Total: ${counts.total || allMatches.length} vetted programs`,
                  data.metadata?.processingTimeMs ? `Completed in ${Math.round(data.metadata.processingTimeMs / 1000)}s` : ''
                ].filter(Boolean));

                setIsLoading(false);
                setStep('results');
              } else if (event.phase === 'error') {
                // Handle error from backend
                throw new Error(event.message || 'Search failed');
              } else {
                // Progress update - use phase-based tracking
                const phaseName = event.phase;
                const message = event.message || event.data?.message;
                
                if (message && phaseName) {
                  // Determine the parent phase (deep-inspection-item groups under deep-inspection)
                  const parentPhase = phaseName === 'deep-inspection-item' ? 'deep-inspection' : phaseName;
                  
                  // Extract count data for deep-inspection-item events
                  const currentCount = phaseName === 'deep-inspection-item' ? event.data?.currentIndex : undefined;
                  const totalCount = phaseName === 'deep-inspection-item' ? event.data?.totalPrograms : undefined;
                  
                  setPhaseProgress(prev => {
                    const existing = prev.find(p => p.phase === parentPhase);
                    
                    if (existing) {
                      // Update existing phase
                      return prev.map((p, idx) => {
                        if (p.phase === parentPhase) {
                          return {
                            ...p,
                            messages: [...p.messages, message],
                            status: 'in-progress' as const,
                            ...(currentCount !== undefined && { currentCount }),
                            ...(totalCount !== undefined && { totalCount })
                          };
                        }
                        // Mark previous phases as complete
                        const currentIndex = prev.findIndex(pp => pp.phase === parentPhase);
                        if (idx < currentIndex && p.status === 'in-progress') {
                          return {
                            ...p,
                            status: 'complete' as const
                          };
                        }
                        return p;
                      });
                    } else {
                      // Mark all previous phases as complete
                      const updatedPrev = prev.map(p => ({
                        ...p,
                        status: 'complete' as const
                      }));
                      
                      // Add new phase
                      return [...updatedPrev, {
                        phase: parentPhase,
                        displayName: phaseDisplayNames[parentPhase] || parentPhase,
                        status: 'in-progress' as const,
                        messages: [message]
                      }];
                    }
                  });
                  
                  // Also keep searchLogs for fallback display
                  setSearchLogs(prev => [...prev, message]);
                }
              }
            } catch (parseError) {
              // Only log parse errors, don't break the stream
              if (parseError instanceof SyntaxError) {
                console.error('Failed to parse SSE event:', parseError);
              } else {
                throw parseError; // Re-throw non-parse errors
              }
            }
          }
        }
      }
    } catch (error) {
      console.error("Error in multi-phase search:", error);
      
      // Don't show abort errors
      if (error.name === 'AbortError') {
        return;
      }
      
      setSearchLogs(prev => [...prev, "Error connecting to server. Using local fallback..."]);

      // Fallback to local matching if API fails
      const fallbackData = { interests: [], vibe: "Neutral" };
      setAiAnalysis(fallbackData);
      setIsLoading(false);
      await finishSearch(fallbackData);
    }
  };

  const finishSearch = async (analysisData) => {
    setSearchLogs(prev => [...prev, 
      `AI Identified Interests: ${analysisData.interests.join(', ') || 'General Mentorship'}`,
      `AI Identified Vibe: ${analysisData.vibe}`,
      "Applying 'Gold Standard' filters (Non-profit, Free)...",
      "Calculating Zone Proximity...",
      "Ranking matches..."
    ]);

    // Run local database matching
    const localResults = PROGRAM_DATABASE.map(prog => {
      const { score, reasons } = calculateMatchScore(profile, prog, analysisData);
      return { ...prog, score, reasons };
    })
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score);

    setMatches(localResults);

    // Also run web search for additional programs
    setSearchLogs(prev => [...prev, "Searching web for additional programs..."]);
    
    const userZone = getZoneFromZip(profile.zip);
    const searchQuery = analysisData.interests.length > 0 
      ? analysisData.interests.slice(0, 2).join(" ") 
      : "mentorship youth development";
    
    const webSearchResults = await callSearchAPI(
      searchQuery,
      analysisData.interests,
      userZone !== "Unknown" ? `${userZone} Los Angeles California` : "Los Angeles California"
    );

    setWebResults(webSearchResults);
    setSearchLogs(prev => [...prev, `Found ${webSearchResults.length} additional web results`]);
    
    setStep('results');
  };

  // CSV Export
  const downloadCSV = () => {
    const headers = ["Program Name", "Organization", "Category", "Match Score", "Tier", "Match Reasons", "Description", "Eligibility", "Link"];
    const rows = matches.map(m => [
      m.name || m.programName || '', 
      m.organization || '',
      m.category || '', 
      `${m.matchScore || m.score || 0}%`, 
      m.tier || '',
      (m.matchReasons || m.reasons || []).join('; '),
      m.description || '',
      m.eligibility || '',
      m.link || m.signupUrl || m.sourceUrl || ''
    ]);
    
    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))].join('\n');
      
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "LevelUp_Matches.csv");
    document.body.appendChild(link);
    link.click();
  };

  return (
    <div className="min-h-screen bg-muted font-sans text-foreground p-4 md:p-8">
      <div className="max-w-2xl mx-auto bg-card shadow-xl rounded-xl overflow-hidden border border-border">
        
        {/* Header */}
        <div className="bg-primary p-6 text-primary-foreground">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white/20 rounded-lg">
                <Sparkles className="text-yellow-300" size={24} />
              </div>
              <h1 className="text-2xl font-bold">Level Up Matcher</h1>
            </div>
            {isLoading && (
              <Loader2 className="text-white/90 animate-spin" size={24} data-testid="header-spinner" />
            )}
          </div>
          <p className="text-primary-foreground/80">
            Find vetted, free, non-profit programs for youth in foster care.
          </p>
        </div>

        {/* STEP 1: UNIFIED INTAKE FORM */}
        {step === 'intake' && (
          <div className="p-6 space-y-6">
            
            {/* Essential Structured Data */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Age (5-25)</label>
                <input 
                  type="number" 
                  min="5"
                  max="25"
                  className="w-full p-2 border border-slate-300 rounded-md focus:ring-2 focus:ring-primary"
                  placeholder="e.g. 14"
                  value={profile.age}
                  onChange={e => setProfile({...profile, age: e.target.value})}
                  data-testid="input-age"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Zip Code</label>
                <input 
                  type="text" 
                  className="w-full p-2 border border-slate-300 rounded-md focus:ring-2 focus:ring-primary"
                  placeholder="e.g. 93534"
                  value={profile.zip}
                  onChange={e => setProfile({...profile, zip: e.target.value})}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Ethnicity</label>
                <select 
                  className="w-full p-2 border border-slate-300 rounded-md"
                  value={profile.ethnicity}
                  onChange={e => setProfile({...profile, ethnicity: e.target.value})}
                >
                  <option value="">Select...</option>
                  <option value="Black/African American">Black/African American</option>
                  <option value="Hispanic/Latino">Hispanic/Latino</option>
                  <option value="Native American">Native American</option>
                  <option value="White">White</option>
                  <option value="Asian">Asian</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Gender</label>
                <select 
                  className="w-full p-2 border border-slate-300 rounded-md"
                  value={profile.gender}
                  onChange={e => setProfile({...profile, gender: e.target.value})}
                >
                  <option value="">Select...</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Non-binary">Non-binary</option>
                </select>
              </div>
            </div>

            {/* The Unified "Story" Field */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tell us about the youth...
              </label>
              <textarea 
                className="w-full p-3 border border-slate-300 rounded-md focus:ring-2 focus:ring-primary h-32 text-sm"
                placeholder="Describe their interests, hobbies, and personality. (e.g. 'He loves video games but is shy in big groups' or 'She wants to learn hair styling and is very energetic.')"
                value={profile.bio}
                onChange={e => setProfile({...profile, bio: e.target.value})}
              />
              <p className="text-xs text-slate-500 mt-1">
                This helps us find programs that match their interests and personality.
              </p>
            </div>

            <div className="pt-2">
              {/* Validation helper */}
              {profile.age && (Number(profile.age) < 5 || Number(profile.age) > 25) && (
                <p className="text-sm text-red-500 mb-2" data-testid="text-age-error">
                  Age must be between 5 and 25 years old.
                </p>
              )}
              {profile.zip && !/^\d{5}$/.test(profile.zip) && (
                <p className="text-sm text-red-500 mb-2" data-testid="text-zip-error">
                  Please enter a valid 5-digit ZIP code.
                </p>
              )}
              <button 
                onClick={runHybridSearch}
                disabled={
                  !profile.age || 
                  !profile.zip || 
                  !profile.bio ||
                  Number(profile.age) < 5 || 
                  Number(profile.age) > 25 ||
                  !/^\d{5}$/.test(profile.zip)
                }
                className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-3 rounded-lg flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
              >
                <Sparkles size={18} /> Analyze & Find Matches
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: SEARCH SIMULATION */}
        {step === 'searching' && (
          <div className="p-8 flex flex-col items-center min-h-[400px]">
            {/* Debug mode header */}
            {!isLoading && loadedSessionId && (
              <div className="mb-6 text-center">
                <div className="text-xs text-slate-400 uppercase tracking-wider mb-1">Debug Progress View</div>
                <div className="text-sm text-slate-600 font-mono" data-testid="text-session-id">{loadedSessionId}</div>
                <div className="mt-3 flex gap-2 justify-center">
                  <Button 
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      window.location.href = window.location.pathname;
                    }}
                    data-testid="button-new-search"
                  >
                    New Search
                  </Button>
                  <Button 
                    size="sm"
                    onClick={() => {
                      window.location.href = `?session=${loadedSessionId}`;
                    }}
                    data-testid="button-view-results"
                  >
                    View Results
                  </Button>
                </div>
              </div>
            )}
            
            {phaseProgress.length > 0 ? (
              <ProgressDisplay 
                phaseProgress={phaseProgress}
              />
            ) : isLoading ? (
              <div className="text-sm text-slate-500 animate-pulse">
                Initializing search...
              </div>
            ) : (
              <div className="text-sm text-slate-500">
                No phases found for this session.
              </div>
            )}
          </div>
        )}

        {/* STEP 3: RESULTS DASHBOARD */}
        {step === 'results' && (
          <div className="flex flex-col h-[600px]">
            <div className="p-4 border-b border-slate-100 bg-slate-50">
              <div className="flex justify-between items-center mb-3">
                <h2 className="font-bold text-slate-800 text-lg">
                  Found {matches.length} Vetted Programs{fallbackResources.length > 0 ? ` + ${fallbackResources.length} Resources` : ''}
                </h2>
                <div className="flex gap-2">
                  <button 
                    onClick={() => setStep('intake')}
                    className="px-3 py-1.5 text-sm font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    New Search
                  </button>
                  <button 
                    onClick={downloadCSV}
                    className="px-3 py-1.5 text-sm font-medium text-primary-foreground bg-primary rounded-md hover:bg-primary/90 flex items-center gap-1"
                  >
                    <Download size={14} /> Export
                  </button>
                </div>
              </div>
              
              {/* Search Profile Card */}
              {(profile.age && profile.zip && aiAnalysis) && (
                <Card data-testid="card-search-profile" className="bg-accent">
                  <CardHeader className="p-3 pb-0">
                    <CardTitle className="flex items-center gap-2 text-sm text-primary" data-testid="text-profile-header">
                      <User size={14} /> Search Profile
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-3 pt-2 text-sm">
                    {/* Demographics row */}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs" data-testid="section-demographics">
                      <div className="flex items-center gap-1">
                        <span className="text-slate-500 font-medium" data-testid="label-age">Age:</span>
                        <span className="text-slate-700" data-testid="text-profile-age">{profile.age}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-500 font-medium" data-testid="label-zip">Zip:</span>
                        <span className="text-slate-700" data-testid="text-profile-zip">{profile.zip}</span>
                      </div>
                      {profile.ethnicity && (
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 font-medium" data-testid="label-ethnicity">Ethnicity:</span>
                          <span className="text-slate-700" data-testid="text-profile-ethnicity">{profile.ethnicity}</span>
                        </div>
                      )}
                      {profile.gender && (
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 font-medium" data-testid="label-gender">Gender:</span>
                          <span className="text-slate-700" data-testid="text-profile-gender">{profile.gender}</span>
                        </div>
                      )}
                    </div>

                    {/* Bio summary */}
                    {profile.bio && (
                      <div className="mb-3" data-testid="section-bio-summary">
                        <span className="text-xs text-slate-500 font-medium" data-testid="label-about">About:</span>
                        <p className="text-xs text-slate-700 mt-0.5 line-clamp-2" data-testid="text-profile-bio">{profile.bio}</p>
                      </div>
                    )}

                    {/* Extracted interests and vibe */}
                    <div className="flex flex-wrap gap-1.5 mb-2" data-testid="section-interests">
                      <span className="text-xs text-slate-500 font-medium self-center" data-testid="label-interests">Interests:</span>
                      {aiAnalysis.interests.length > 0 ? (
                        aiAnalysis.interests.map((int, i) => (
                          <Badge key={i} variant="secondary" className="text-xs" data-testid={`badge-interest-${i}`}>{int}</Badge>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400 italic" data-testid="text-no-interests">General</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5" data-testid="section-vibe">
                      <span className="text-xs text-slate-500 font-medium self-center" data-testid="label-vibe">Vibe:</span>
                      <Badge variant="secondary" className="text-xs" data-testid="badge-vibe">{aiAnalysis.vibe}</Badge>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
              {matches.length === 0 && fallbackResources.length === 0 ? (
                <div className="text-center py-12">
                  <XCircle className="mx-auto text-slate-300 mb-3" size={48} />
                  <h3 className="text-lg font-semibold text-slate-700">No Matches Found</h3>
                  <p className="text-slate-500 text-sm mt-1">
                    Try checking your zip code or adding more detail to the bio.
                  </p>
                </div>
              ) : (
                <>
                  {/* Best Bets - from v2 API tier */}
                  {matches.some(m => m.tier === 'best-bet') && (
                    <div className="mb-6">
                      <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                        <Star size={12} className="text-emerald-500" /> Best Bets (Free + Local + AI Verified)
                      </h3>
                      {matches.filter(m => m.tier === 'best-bet').map(prog => (
                        <ResultsCard key={prog.id} program={prog} tier={1} />
                      ))}
                    </div>
                  )}

                  {/* Good Options - from v2 API tier */}
                  {matches.some(m => m.tier === 'good-option') && (
                    <div className="mb-6">
                      <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                        <Heart size={12} className="text-blue-500" /> Good Options
                      </h3>
                      {matches.filter(m => m.tier === 'good-option').map(prog => (
                        <ResultsCard key={prog.id} program={prog} tier={2} />
                      ))}
                    </div>
                  )}

                  {/* Worth Exploring - from v2 API tier */}
                  {matches.some(m => m.tier === 'worth-exploring') && (
                    <div className="mb-6">
                      <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">
                        Worth Exploring
                      </h3>
                      {matches.filter(m => m.tier === 'worth-exploring').map(prog => (
                        <ResultsCard key={prog.id} program={prog} tier={3} />
                      ))}
                    </div>
                  )}

                  {/* Fallback Resources - always shown for support */}
                  {fallbackResources.length > 0 && (
                    <div className="mb-6">
                      <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                        <Search size={12} className="text-amber-500" /> Additional Resources
                      </h3>
                      <p className="text-xs text-slate-500 mb-3">
                        These are trusted organizations that support foster youth.
                      </p>
                      {fallbackResources.map((resource, idx) => (
                        <div key={idx} className="bg-white border border-slate-200 rounded-lg p-4 mb-3">
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <h4 className="font-semibold text-slate-800">{resource.name}</h4>
                              <p className="text-sm text-slate-600 mt-1">{resource.description}</p>
                              <span className="text-xs text-slate-400 mt-1 inline-block capitalize">{resource.type} resource</span>
                            </div>
                            <a 
                              href={resource.url} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-sm font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 shrink-0"
                              data-testid={`link-fallback-${idx}`}
                            >
                              Visit <ArrowRight size={14} />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <LevelUpMatcher />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
