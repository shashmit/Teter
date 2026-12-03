'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Shuffle } from 'lucide-react';

import { MAX_FILE_BYTES } from '@/lib/chunked-upload';
import { formatFileSize } from '@/lib/file-content';

/** Same source as layout.tsx's canonical URL, so the headline shows the real address. */
const SITE_HOST = new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://teter.vercel.app').host;

const VALID_ID = /^[a-zA-Z0-9_-]{1,64}$/;

/** How long typing has to pause before the name is looked up. */
const CHECK_DELAY_MS = 350;

type Availability =
  | { status: 'idle' }
  | { status: 'checking'; id: string }
  | { status: 'free'; id: string }
  | { status: 'taken'; id: string }
  | { status: 'error'; id: string };

function randomName() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const length = Math.floor(Math.random() * 5) + 6;
  let result = '';
  for (let i = 0; i < length; i++) result += chars.charAt(Math.floor(Math.random() * chars.length));
  return result;
}

async function lookUp(id: string, signal?: AbortSignal): Promise<boolean> {
  const response = await fetch(`/api/snippets/check?id=${encodeURIComponent(id)}`, { signal });
  if (!response.ok) throw new Error('Lookup failed');
  const data = await response.json();
  return Boolean(data.exists);
}

/*
 * The address is the headline: claiming a URL is the whole product, so the
 * field you type it into is the biggest thing on the page. Availability is
 * looked up as you type, so the button can say exactly what it will do.
 */
export default function Landing() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [siteId, setSiteId] = useState('');
  const [availability, setAvailability] = useState<Availability>({ status: 'idle' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const trimmed = siteId.trim();
  const isValid = VALID_ID.test(trimmed);
  const isInvalid = trimmed.length > 0 && !isValid;
  // Only a result for what's in the field right now counts.
  const current = availability.status !== 'idle' && availability.id === trimmed ? availability.status : 'idle';

  useEffect(() => {
    if (!isValid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setAvailability({ status: 'checking', id: trimmed });
      lookUp(trimmed, controller.signal)
        .then(exists => setAvailability({ status: exists ? 'taken' : 'free', id: trimmed }))
        .catch(err => {
          if (!controller.signal.aborted) {
            console.error('Availability check failed:', err);
            setAvailability({ status: 'error', id: trimmed });
          }
        });
    }, CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, isValid]);

  const create = async (id: string) => {
    const files = [{ id: Date.now().toString(), name: 'main.txt', content: '' }];
    const response = await fetch('/api/snippets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shortId: id, files }),
    });
    // Someone claimed it between the lookup and now; it exists either way.
    if (response.status === 409) return;
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || "Couldn't create the snippet. Try again.");
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    if (!isValid) return;

    setIsSubmitting(true);
    setError('');
    try {
      // Enter can beat the debounced lookup; ask now rather than guess.
      const exists = current === 'free' ? false : current === 'taken' ? true : await lookUp(trimmed);
      if (!exists) await create(trimmed);
      router.push(`/${trimmed}`);
    } catch (err) {
      setError(err instanceof Error && err.message !== 'Lookup failed'
        ? err.message
        : "Couldn't reach the server. Check your connection and try again.");
      setIsSubmitting(false);
    }
  };

  const pickRandom = () => {
    setSiteId(randomName());
    setError('');
    inputRef.current?.focus();
  };

  let note: React.ReactNode = 'Pick a name for your snippet. Anyone with the link can view it.';
  let noteTone = '';
  if (isInvalid) {
    note = trimmed.length > 64
      ? 'Names can be at most 64 characters.'
      : 'Use letters, numbers, hyphens and underscores only.';
    noteTone = 'is-warning';
  } else if (current === 'checking' || (isValid && current === 'idle')) {
    note = 'Checking the name…';
  } else if (current === 'free') {
    note = <><strong>{trimmed}</strong> is free. Continuing creates it.</>;
    noteTone = 'is-free';
  } else if (current === 'taken') {
    note = <><strong>{trimmed}</strong> already exists. Continuing opens it.</>;
    noteTone = 'is-taken';
  } else if (current === 'error') {
    note = "Couldn't check this name. You can still continue.";
  }

  const actionLabel = current === 'taken' ? 'Open snippet' : current === 'free' ? 'Create snippet' : 'Continue';

  return (
    <div className="home">
      <header className="home-header">
        <span className="home-wordmark">Teter</span>
      </header>

      <form className="home-hero" onSubmit={handleSubmit} noValidate>
        <h1 className="sr-only">Create or open a Teter snippet</h1>
        <label htmlFor="siteId" className="home-url">
          <span className="home-url-host">{SITE_HOST}/</span>
          <input
            ref={inputRef}
            id="siteId"
            type="text"
            className="home-url-input"
            placeholder="your-name"
            value={siteId}
            onChange={(e) => {
              setSiteId(e.target.value);
              setError('');
            }}
            maxLength={80}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            aria-describedby="siteId-note"
            aria-invalid={isInvalid || undefined}
            // Grows with the name, so a long one wraps under the host instead of scrolling out of view.
            style={{ width: `${Math.max(siteId.length, 9) + 1}ch` }}
          />
        </label>

        <p id="siteId-note" className={`home-note ${noteTone}`} aria-live="polite">
          {note}
        </p>

        {error && <p className="home-error" role="alert">{error}</p>}

        <div className="home-actions">
          <button
            type="submit"
            className="btn btn-primary home-submit"
            disabled={isSubmitting || isInvalid}
          >
            {isSubmitting && <Loader2 className="animate-spin" size={16} />}
            {isSubmitting ? (current === 'taken' ? 'Opening…' : 'Creating…') : actionLabel}
          </button>
          <button type="button" className="btn home-random" onClick={pickRandom}>
            <Shuffle size={15} />
            Random name
          </button>
        </div>
      </form>

      <ul className="home-facts">
        <li>Upload single files or whole folders; the structure is kept.</li>
        <li>Files up to {formatFileSize(MAX_FILE_BYTES)} each.</li>
        <li>Changes save automatically once the snippet exists.</li>
      </ul>
    </div>
  );
}
