'use client';
import { useEffect, useState } from 'react';
import { isSoundEnabled, playPageFlip, setSoundEnabled } from '@/lib/sound';

/** Small toggle for the page-turn sound. Persists the choice in localStorage. */
export function SoundToggle({ className = '' }: { className?: string }) {
  const [on, setOn] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setOn(isSoundEnabled());
    setReady(true);
  }, []);

  function toggle() {
    const next = !on;
    setSoundEnabled(next);
    setOn(next);
    if (next) playPageFlip(); // audible confirmation when switching on
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={ready ? on : undefined}
      title={on ? 'Page-turn sound is on' : 'Page-turn sound is off'}
      aria-label={on ? 'Turn page-turn sound off' : 'Turn page-turn sound on'}
      className={className || 'passport-search-btn'}
    >
      <span aria-hidden="true">{on ? '🔊' : '🔇'}</span>
      <span className="hidden md:inline">{on ? 'Sound on' : 'Sound off'}</span>
    </button>
  );
}
