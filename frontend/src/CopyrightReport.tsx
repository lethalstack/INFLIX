import { useState, type FormEvent } from 'react';

export default function CopyrightReport() {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status !== 'idle') return;
    const fields = new FormData(event.currentTarget);
    const [name, email, work, location] = ['name', 'email', 'work', 'location'].map((key) =>
      String(fields.get(key) || '').trim(),
    );
    if (!name || !email || !work || !location) {
      setError('Please complete all fields.');
      return;
    }
    setError('');
    setStatus('sending');
    const message = [
      '[Copyright report]',
      'Signed by: ' + name,
      'Original work: ' + work,
      'Reported use: ' + location,
      confirmation,
    ].join('\n');
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'other', email, message }),
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setStatus('sent');
        return;
      }
      setError(result.error || 'Could not submit your report. Please try again.');
    } catch {
      setError('Could not confirm submission. Check your connection and try again.');
    }
    setStatus('idle');
  }

  if (status === 'sent')
    return (
      <section role="status">
        <h2>Report received</h2>
        <p>Thank you. Your copyright report has been saved for review.</p>
      </section>
    );
  return (
    <form className="copyright-report" onSubmit={submit}>
      <label>
        Full name (electronic signature)
        <input name="name" autoComplete="name" maxLength={100} required />
      </label>
      <label>
        Contact email
        <input type="email" name="email" autoComplete="email" maxLength={254} required />
      </label>
      <label>
        Original work and your relationship to it
        <textarea name="work" rows={3} maxLength={600} required />
      </label>
      <label>
        INFLIX link or room details and description of the issue
        <textarea name="location" rows={4} maxLength={950} required />
      </label>
      <label>
        <input type="checkbox" required /> {confirmation}
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={status === 'sending'}>
        {status === 'sending' ? 'Sending…' : 'Submit report'}
      </button>
    </form>
  );
}

const confirmation =
  'I believe in good faith that this use is unauthorized by the rights holder, their agent or the law. I confirm this report is accurate and I own the rights or represent the owner.';
