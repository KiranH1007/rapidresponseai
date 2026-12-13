import React, { useState, useRef, useEffect } from 'react';
import type { ChatMessage } from '../types';
import { SendIcon } from './icons/SendIcon';

interface FollowUpChatProps {
    history: ChatMessage[];
    onSendMessage: (message: string) => void;
    isLoading: boolean;
    clarifyingQuestions?: string[];
}

const CLARIFYING_QUICK_REPLIES = ['Yes', 'No', 'Not sure'] as const;
const YES_NO_PREFIX_REGEX = /^(is|are|do|does|did|has|have|can|could|was|were|will|would|should)\b/i;

/**
 * Determines whether a clarifying question expects a binary Yes/No answer.
 *
 * Args:
 *     question (string): Clarifying question text.
 *
 * Returns:
 *     boolean: True when Yes/No/Not sure quick replies make semantic sense.
 */
function isYesNoQuestion(question: string): boolean {
    return YES_NO_PREFIX_REGEX.test(question.trim());
}

/**
 * Converts lightweight Markdown (`**bold**` and `* ` bullets) into safe React elements
 * so raw asterisks never clutter emergency chat bubbles.
 *
 * Args:
 *     text (string): Raw chat message text.
 *
 * Returns:
 *     React.ReactNode: Cleanly formatted inline JSX nodes.
 */
function renderFormattedChatText(text: string): React.ReactNode {
    const lines = text.split('\n');
    return lines.map((rawLine, lineIdx) => {
        const normalizedLine = rawLine.replace(/^(\s*)\*\s+/, '$1• ');
        const segments = normalizedLine.split(/(\*\*[^*]+\*\*)/g);
        return (
            <React.Fragment key={lineIdx}>
                {segments.map((segment, segIdx) => {
                    if (segment.startsWith('**') && segment.endsWith('**') && segment.length > 4) {
                        return (
                            <strong key={segIdx} className="font-semibold text-white">
                                {segment.slice(2, -2)}
                            </strong>
                        );
                    }
                    return <React.Fragment key={segIdx}>{segment}</React.Fragment>;
                })}
                {lineIdx < lines.length - 1 && <br />}
            </React.Fragment>
        );
    });
}

/**
 * Interactive follow-up Q&A panel with 1-tap quick-reply chips for model
 * clarifying questions and a streaming-compatible message thread.
 *
 * Args:
 *     props (FollowUpChatProps): Chat history, send callback, loading flag, and optional clarifying questions.
 *
 * Returns:
 *     React.ReactElement: Accessible follow-up chat interface.
 */
export const FollowUpChat: React.FC<FollowUpChatProps> = ({
    history,
    onSendMessage,
    isLoading,
    clarifyingQuestions = [],
}) => {
    const [input, setInput] = useState('');
    const [answeredReplies, setAnsweredReplies] = useState<Record<number, string>>({});
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }

    useEffect(scrollToBottom, [history]);

    const handleSend = (e: React.FormEvent) => {
        e.preventDefault();
        if (input.trim() && !isLoading) {
            onSendMessage(input.trim());
            setInput('');
        }
    }

    const handleQuickReply = (questionIndex: number, question: string, reply: string) => {
        if (isLoading) return;
        setAnsweredReplies((prev) => ({ ...prev, [questionIndex]: reply }));
        onSendMessage(`${question} — ${reply}`);
    };

    const handleOpenQuestionFocus = (question: string) => {
        if (isLoading) return;
        setInput(`Regarding "${question}": `);
        inputRef.current?.focus();
    };

    const visibleQuestions = clarifyingQuestions.filter((q) => q.trim().length > 0).slice(0, 2);

    return (
        <div className="p-4 bg-slate-800/50 min-h-[16rem] flex flex-col">
            <h3 className="text-base font-semibold text-cyan-300 mb-2">Follow-up Assistant</h3>

            {visibleQuestions.length > 0 && (
                <div
                    aria-label="Clarifying questions"
                    className="mb-3 space-y-2 rounded-lg bg-slate-900/60 border border-cyan-500/30 p-3"
                >
                    <p className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                        Clarifying Questions
                    </p>
                    {visibleQuestions.map((question, qIndex) => {
                        const binary = isYesNoQuestion(question);
                        return (
                            <div key={qIndex} className="space-y-1.5">
                                <p className="text-xs sm:text-sm text-slate-200">{question}</p>
                                <div className="flex flex-wrap gap-2">
                                    {binary ? (
                                        CLARIFYING_QUICK_REPLIES.map((reply) => {
                                            const isChosen = answeredReplies[qIndex] === reply;
                                            return (
                                                <button
                                                    key={reply}
                                                    type="button"
                                                    disabled={isLoading}
                                                    aria-pressed={isChosen}
                                                    aria-label={`Answer "${question}": ${reply}`}
                                                    onClick={() => handleQuickReply(qIndex, question, reply)}
                                                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                                        isChosen
                                                            ? 'bg-cyan-600 border-cyan-400 text-white'
                                                            : 'bg-slate-700/80 border-slate-600 text-cyan-200 hover:bg-slate-700 hover:border-cyan-400'
                                                    }`}
                                                >
                                                    {reply}
                                                </button>
                                            );
                                        })
                                    ) : (
                                        <button
                                            type="button"
                                            disabled={isLoading}
                                            aria-label={`Reply to "${question}" in chat`}
                                            onClick={() => handleOpenQuestionFocus(question)}
                                            className="px-3 py-1 rounded-full text-xs font-semibold border bg-slate-700/80 border-slate-600 text-cyan-200 hover:bg-slate-700 hover:border-cyan-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            Reply in chat
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="flex-grow max-h-56 overflow-y-auto pr-2 space-y-3">
                {history.map((msg, index) => (
                    <div key={index} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-xs md:max-w-md lg:max-w-lg px-4 py-2 rounded-xl ${msg.role === 'user' ? 'bg-cyan-600 text-white' : 'bg-slate-700 text-slate-200'}`}>
                           <p className="text-sm whitespace-pre-wrap">
                                {renderFormattedChatText(msg.text)}
                                {msg.role === 'model' && isLoading && index === history.length - 1 && (
                                    <span className="inline-block w-2 h-4 bg-slate-400 ml-1 animate-pulse align-bottom" style={{ animationDuration: '1s' }}></span>
                                )}
                            </p>
                        </div>
                    </div>
                ))}
                {isLoading && history[history.length - 1]?.role !== 'model' && (
                    <div className="flex justify-start">
                         <div className="max-w-xs md:max-w-md lg:max-w-lg px-4 py-2 rounded-xl bg-slate-700 text-slate-200">
                           <div className="flex items-center space-x-2">
                                <div className="w-2 h-2 bg-slate-400 rounded-full animate-pulse [animation-delay:-0.3s]"></div>
                                <div className="w-2 h-2 bg-slate-400 rounded-full animate-pulse [animation-delay:-0.15s]"></div>
                                <div className="w-2 h-2 bg-slate-400 rounded-full animate-pulse"></div>
                           </div>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>
            <form onSubmit={handleSend} className="mt-4 flex items-center space-x-2">
                <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask a question..."
                    className="flex-grow bg-slate-700 border border-slate-600 rounded-full py-2 px-4 text-slate-200 focus:ring-2 focus:ring-cyan-500 focus:border-cyan-500 transition-colors"
                    disabled={isLoading}
                />
                <button
                    type="submit"
                    disabled={isLoading || !input.trim()}
                    className="bg-cyan-600 text-white rounded-full p-3 hover:bg-cyan-700 disabled:bg-slate-600 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    aria-label="Send message"
                >
                    <SendIcon className="h-5 w-5" />
                </button>
            </form>
        </div>
    );
};
