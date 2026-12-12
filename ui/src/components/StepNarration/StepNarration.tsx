'use client';

import { useEffect } from 'react';

export default function StepNarration({ text, enabled }: { text: string; enabled: boolean }) {
  useEffect(() => {
    if (!enabled || !('speechSynthesis' in window)) return undefined;
    const speech = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.rate = 0.88;
    utterance.pitch = 1.05;
    let started = false;
    const speak = () => {
      if (started) return;
      started = true;
      const voices = speech
        .getVoices()
        .filter((voice) => voice.lang.toLowerCase().startsWith('ko'));
      utterance.voice =
        voices.find((voice) => /natural|neural|premium|enhanced/i.test(voice.name)) ??
        voices.find((voice) => !voice.localService) ??
        voices[0] ??
        null;
      speech.cancel();
      speech.speak(utterance);
    };
    if (speech.getVoices().length > 0) speak();
    else speech.addEventListener('voiceschanged', speak);
    const fallback = window.setTimeout(speak, 1200);
    return () => {
      window.clearTimeout(fallback);
      speech.removeEventListener('voiceschanged', speak);
      speech.cancel();
    };
  }, [text, enabled]);

  return null;
}
