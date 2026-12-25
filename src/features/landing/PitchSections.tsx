import { useEffect } from 'react';
import './pitchSections.css';

const FAQS = [
  ['Do I need 3D software?', 'No. Choose a template or scan your own rectangular room. Five guided photos give you a model to check before you add art in Studio. Your room photos stay in the browser. A draft stays on your device.'],
  ['Can I publish without an account?', 'Yes. Guests can publish a public Space. During early access, the hosting preview lasts 365 days. You can also request a spot in Explore. If approved, a guest listing ends seven days after first publication.'],
  ['How do I keep control of a guest Space?', 'Create and verify a new account in the same browser before signing out or clearing site data. Signing in to an existing account won’t transfer guest Spaces. Updates require a verified account and won’t restart the Explore window.'],
  ['Can I keep a show private?', 'With a verified account, choose public, unlisted or private access. Invite verified Viewers or Editors to private Spaces. Editors can update the show at the same link. Only the owner manages access and deletion.'],
  ['Can visitors use a phone?', 'Yes. Visitors can enter on modern mobile and desktop browsers. You can arrange work on either, with more precise control on a larger screen.'],
  ['Where are my files stored?', 'Published images and covers use Firebase Storage. Space data and access roles use Firestore. Only upload work you have the right to share. Permanent hosting and billing are not active.'],
] as const;

export function PitchSections() {
  useEffect(() => {
    if (location.hash === '#pilot-faq') document.getElementById('pilot-faq')?.scrollIntoView({ behavior: 'instant' });
  }, []);
  return (
    <section className="aura-faq" id="pilot-faq" aria-labelledby="aura-faq-title">
      <div>
        <p className="eyebrow">LIEUVA Early Access</p>
        <h2 id="aura-faq-title">Before you <em>start.</em></h2>
      </div>
      <div className="aura-faq-list">
        {FAQS.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}<i aria-hidden="true">+</i></summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
