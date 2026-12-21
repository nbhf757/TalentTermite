// Safety net for the drawing (Nathan 2026-12-21): a bug in the drawing showed a blank white screen (Tyler, Dec 17).
// Now only the drawing area is swapped for a card with a Reload button. The proposal, drawing included, lives in the
// app (and is saved on the iPad as the rep works), so reloading the drawing loses nothing. The error is sent in as a
// feedback note so it gets fixed without the rep having to report it.
import { Component, type ReactNode } from 'react';
import { queueDraft, sendFeedback, unqueue } from '../lib/feedback';

export default class DrawingBoundary extends Component<{ children: ReactNode }, { error: Error | null; tries: number }> {
  state = { error: null as Error | null, tries: 0 };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) {
    const d = {
      client_ref: crypto.randomUUID(), screen: 'Drawing (automatic)', proposal_ref: null, screenshot: null,
      message: `Automatic report: the drawing hit an error and showed the reload card. ${error.message}`.slice(0, 900),
      context: { stack: (error.stack ?? '').slice(0, 1500), auto: true },
    };
    queueDraft(d); // goes later if there's no signal
    sendFeedback(d).then(() => unqueue(d.client_ref)).catch(() => { /* waits in the queue */ });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card drawing-crash">
        <strong>Something went wrong with the drawing.</strong>
        <p className="small">Your walls and marks are still here. Tap Reload to bring the drawing back. The office was told automatically.</p>
        <button className="primary" onClick={() => this.setState(s => ({ error: null, tries: s.tries + 1 }))}>Reload the drawing</button>
      </div>
    );
  }
}
